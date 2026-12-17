// Server-side checks for a deal's meeting presentation (meeting.html). Server only.

import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAgent } from "@/lib/agent-auth";
import { capabilities, type Role } from "@/lib/auth";
import { requireCapability } from "@/lib/auth-server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { PRESENTATION_MAX_BYTES } from "@/lib/meetings";

export interface PresentationMeta {
  deal: string;
  pitch: string;
  status: "draft" | "approved";
  approved_by: string;
  approved_on: string | null;
  version: number | null;
}

export type Editor = { ok: true; admin: SupabaseClient; userId: string; role: Role } | { ok: false; status: number; error: string };

/** A deal-team editor, by API token (Claude Code) or by signed-in session (the dashboard). */
export async function requirePresentationEditor(request: NextRequest): Promise<Editor> {
  if ((request.headers.get("authorization") ?? "").startsWith("Bearer ")) {
    const auth = await requireAgent(request);
    if (!auth.ok) return { ok: false, status: auth.status, error: auth.error };
    const { admin, role, userId } = auth.caller;
    if (!capabilities(role).canEditContent) return { ok: false, status: 403, error: "Deal team editors only." };
    return { ok: true, admin, userId, role };
  }
  const caller = await requireCapability("canEditContent");
  if (!caller) return { ok: false, status: 403, error: "Deal team editors only." };
  try {
    return { ok: true, admin: createSupabaseAdminClient(), userId: caller.user.id, role: caller.role };
  } catch {
    return { ok: false, status: 503, error: "Uploads are not configured on the server." };
  }
}

export function storagePath(caseId: string): string {
  return `${caseId}/meeting-${Date.now()}.html`;
}

export function isValidStoragePath(caseId: string, path: unknown): path is string {
  return typeof path === "string" && new RegExp(`^${caseId}/meeting-\\d+\\.html$`).test(path);
}

/** Reads the `meeting-meta` header the brief asks for at the top of every presentation. */
export function parseMeta(html: string): { meta: PresentationMeta | null; error?: string } {
  const m = html.match(/<script[^>]*\bid=["']meeting-meta["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return { meta: null, error: "The file has no meeting-meta header (see the meeting brief)." };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(m[1]);
  } catch {
    return { meta: null, error: "The meeting-meta header is not valid JSON." };
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const deal = str(raw.deal);
  const pitch = str(raw.pitch);
  if (!deal || !pitch) return { meta: null, error: "The meeting-meta header needs a deal name and a pitch." };
  const date = str(raw.approved_on);
  return {
    meta: {
      deal: deal.slice(0, 200),
      pitch: pitch.slice(0, 400),
      status: raw.status === "approved" ? "approved" : "draft",
      approved_by: str(raw.approved_by).slice(0, 200),
      approved_on: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      version: typeof raw.version === "number" && Number.isInteger(raw.version) && raw.version > 0 ? raw.version : null,
    },
  };
}

// Words and calls that should not be in a presentation shown to a prospect. A warning
// to the approver, not a guarantee: the person who approves the file is the control.
const SENSITIVE: [RegExp, string][] = [
  [/\braised\b/i, 'mentions "raised" (amounts raised are internal)'],
  [/\bremaining\b/i, 'mentions "remaining" (amounts remaining are internal)'],
  [/\bsponsor\b/i, 'mentions "sponsor" (the brief asks for no sponsor)'],
  [/\bteam\b/i, 'mentions "team" (the brief asks for no team section)'],
  [/\bcase review\b/i, "mentions the internal Case Review"],
  [/onedrive|sharepoint|claude\.ai/i, "contains an internal link or tool name"],
];
const NETWORK: [RegExp, string][] = [
  [/\bfetch\s*\(/, "calls fetch() (no outside requests are allowed)"],
  [/XMLHttpRequest|WebSocket|sendBeacon|EventSource/, "uses a network API (no outside requests are allowed)"],
  [/@import|<link\b/i, "loads an outside stylesheet or resource"],
  [/(?:src|href|action)\s*=\s*["']?\s*(?:https?:)?\/\//i, "points to an outside address"],
  [/url\(\s*["']?\s*https?:/i, "loads an outside image or font"],
];

export function scanPresentation(html: string): string[] {
  // Embedded images and fonts are huge and meaningless to the scan.
  const text = html.replace(/data:[a-z0-9.+/-]+;base64,[A-Za-z0-9+/=]+/gi, "data:");
  const warnings: string[] = [];
  for (const [re, msg] of [...SENSITIVE, ...NETWORK]) if (re.test(text)) warnings.push(msg);
  return warnings;
}

export function checkSize(bytes: number): string | null {
  return bytes > PRESENTATION_MAX_BYTES ? "The file is larger than 15 MB." : null;
}
