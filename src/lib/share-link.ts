// Public 48-hour links to meeting presentations. Server only.
// The link carries what it opens and when it expires, signed so neither can be changed.
// Nothing is stored: to cut a link off early, set the deal's presentation back to draft.

import { createHmac, timingSafeEqual } from "node:crypto";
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

export function createShareToken(payload: SharePayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data).toString("base64url")}`;
}

/** The payload of a genuine, unexpired token; otherwise null. */
export function readShareToken(token: string): SharePayload | null {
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
