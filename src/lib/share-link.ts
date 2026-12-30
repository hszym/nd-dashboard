// Public 48-hour links to meeting presentations. Server only.
// A link is a short random code; what it opens and when it expires are in the table `share_links`.
// To cut a link off early, delete its row or set the deal's presentation back to draft.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

export const SHARE_HOURS = 48;

export interface SharePayload {
  /** Deals whose presentation the link opens. */
  c: string[];
  /** Who it was prepared for. */
  n: string;
  /** Expiry, in seconds since 1970. */
  e: number;
}

function sign(data: string): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  // A prefix keeps these signatures separate from any other use of the key.
  return createHmac("sha256", `presentation-share:${secret}`).update(data).digest();
}

/** Stores a new link and returns its code (11 characters, 64 random bits). */
export async function createShare(payload: SharePayload, userId: string): Promise<string> {
  const admin = createSupabaseAdminClient();
  // Expired links are of no further use.
  await admin.from("share_links").delete().lt("expires_at", new Date().toISOString());
  const code = randomBytes(8).toString("base64url");
  const { error } = await admin.from("share_links").insert({
    code,
    case_ids: payload.c,
    prepared_for: payload.n,
    expires_at: new Date(payload.e * 1000).toISOString(),
    created_by: userId,
  });
  if (error) throw new Error(error.message);
  return code;
}

/** What a genuine, unexpired link opens; otherwise null. */
export async function readShare(token: string): Promise<SharePayload | null> {
  // The first links were long signed tokens (with a dot); they die within 48 hours of the change.
  if (token.includes(".")) return readSignedToken(token);
  if (!/^[\w-]{11}$/.test(token) || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const { data } = await createSupabaseAdminClient()
    .from("share_links")
    .select("case_ids, prepared_for, expires_at")
    .eq("code", token)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data
    ? { c: data.case_ids as string[], n: data.prepared_for as string, e: Date.parse(data.expires_at) / 1000 }
    : null;
}

function readSignedToken(token: string): SharePayload | null {
  const [data, mac, extra] = token.split(".");
  // Without the server key no link can be genuine.
  if (!data || !mac || extra !== undefined || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const given = Buffer.from(mac, "base64url");
  const expected = sign(data);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SharePayload;
  return payload.e > Date.now() / 1000 ? payload : null;
}

/** The shared deals that still have an approved presentation, in the link's order. */
export async function sharedDeals(caseIds: string[]) {
  const admin = createSupabaseAdminClient();
  const [p, c] = await Promise.all([
    admin.from("case_presentations").select("case_id, pitch, html_path").eq("status", "approved").in("case_id", caseIds),
    admin.from("cases").select("id, name, logo_url, brand_colors").in("id", caseIds),
  ]);
  return caseIds.flatMap((id) => {
    const presentation = p.data?.find((x) => x.case_id === id);
    const deal = c.data?.find((x) => x.id === id);
    return presentation && deal ? [{ ...deal, pitch: presentation.pitch as string | null, path: presentation.html_path as string }] : [];
  });
}
