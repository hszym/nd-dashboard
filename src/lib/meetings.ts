// Types and browser helpers for prospect meetings (client-safe: no server imports).

export type PresentationStatus = "draft" | "approved";

/** A deal's tailor-made presentation (table `case_presentations`). */
export interface CasePresentation {
  case_id: string;
  title: string;
  pitch: string | null;
  status: PresentationStatus;
  approved_by: string | null;
  approved_on: string | null;
  version: number;
  html_path: string;
  size_bytes: number;
  warnings: string[];
  updated_at: string;
}

export type MeetingStatus = "planned" | "held";

export interface Meeting {
  id: string;
  prospect_name: string;
  nda_id: string | null;
  /** The investor in the list, when the prospect already is one: the recap then fills their interest matrix. */
  investor_id: string | null;
  sales_id: string;
  case_ids: string[];
  shown_case_ids: string[];
  status: MeetingStatus;
  held_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type InterestLevel = "interested" | "maybe" | "not";
export const INTEREST_LEVELS: { value: InterestLevel; label: string }[] = [
  { value: "interested", label: "Interested" },
  { value: "maybe", label: "Maybe" },
  { value: "not", label: "Not for them" },
];

export type FollowupStatus = "to_do" | "in_progress" | "done";
export const FOLLOWUP_STATUSES: { value: FollowupStatus; label: string }[] = [
  { value: "to_do", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];

export interface MeetingInterest {
  id: string;
  meeting_id: string;
  case_id: string;
  level: InterestLevel;
  note: string | null;
  followup_status: FollowupStatus;
  assignee_id: string | null;
  followup_note: string | null;
  followup_done_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShareLink {
  url: string;
  expiresAt: string;
  count: number;
  skipped: number;
}

/** A public 48-hour link to these deals' approved presentations. */
export async function createShareLink(meetingId: string, caseIds: string[]): Promise<ShareLink> {
  const res = await fetch("/api/share", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ meetingId, caseIds }),
  });
  const body = (await res.json().catch(() => null)) as (ShareLink & { error?: string }) | null;
  if (!res.ok || !body?.url) throw new Error(body?.error ?? "Could not create the link.");
  return body;
}

/** "Friday 25 December at 14:30" */
export const shareExpiry = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Up to this size a presentation can be uploaded (matches the bucket limit). */
export const PRESENTATION_MAX_BYTES = 15 * 1024 * 1024;
export const PRESENTATIONS_BUCKET = "meeting-presentations";

/**
 * Wraps a presentation for the sandboxed frame: a Content-Security-Policy that allows
 * only what is inside the file (no network at all), so a faulty or careless file can
 * neither load anything from outside nor send anything out.
 */
export function prepareSandboxHtml(html: string): string {
  const csp =
    "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; " +
    "style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; " +
    "form-action 'none'; base-uri 'none'";
  const tag = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  // It must come first so nothing runs before the policy applies.
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => `${m}${tag}`);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${tag}</head>`);
  return `<!doctype html><html><head>${tag}</head><body>${html}</body></html>`;
}

// ---------------------------------------------------------------------------
// Offline cache: presentations downloaded on good wifi, kept on the device.
// ---------------------------------------------------------------------------

export interface CachedPresentation {
  caseId: string;
  version: number;
  html: string;
  savedAt: number;
}

const DB_NAME = "nd-meetings";
const STORE = "presentations";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "caseId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheGet(caseId: string): Promise<CachedPresentation | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(caseId);
      req.onsuccess = () => resolve((req.result as CachedPresentation | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function cachePut(entry: CachedPresentation): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/** Loads a presentation: the device copy when it is current, else from the server (and saves it). */
export async function loadPresentationHtml(
  caseId: string,
  version: number | null
): Promise<{ html: string; version: number; fromCache: boolean } | null> {
  const cached = await cacheGet(caseId);
  if (cached && (version === null || cached.version === version)) {
    return { html: cached.html, version: cached.version, fromCache: true };
  }
  try {
    const res = await fetch(`/api/presentations/${caseId}/file`, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { html: string; version: number };
    await cachePut({ caseId, version: body.version, html: body.html, savedAt: Date.now() });
    return { html: body.html, version: body.version, fromCache: false };
  } catch {
    // Offline or failed: an older copy on the device is better than nothing.
    return cached ? { html: cached.html, version: cached.version, fromCache: true } : null;
  }
}

// ---------------------------------------------------------------------------
// What happens during a meeting is kept on the device first and synced when online.
// ---------------------------------------------------------------------------

export interface MeetingLocalState {
  /** Deals opened during the meeting. */
  shown: string[];
  /** Deals bookmarked during the meeting. */
  flagged: string[];
  /** Deals whose bookmark was removed again (so the server row can be removed). */
  unflagged: string[];
  /** Something has not reached the server yet. */
  dirty: boolean;
  /** "End meeting" was pressed; the meeting is closed on the server as soon as there is a connection. */
  ended: boolean;
}

const stateKey = (meetingId: string) => `nd-meeting-${meetingId}`;

export function readMeetingState(meetingId: string): MeetingLocalState {
  try {
    const raw = JSON.parse(localStorage.getItem(stateKey(meetingId)) ?? "null");
    if (raw && Array.isArray(raw.shown) && Array.isArray(raw.flagged)) {
      return {
        shown: raw.shown,
        flagged: raw.flagged,
        unflagged: raw.unflagged ?? [],
        dirty: Boolean(raw.dirty),
        ended: Boolean(raw.ended),
      };
    }
  } catch {
    // Fall through to an empty state.
  }
  return { shown: [], flagged: [], unflagged: [], dirty: false, ended: false };
}

export function writeMeetingState(meetingId: string, state: MeetingLocalState) {
  try {
    localStorage.setItem(stateKey(meetingId), JSON.stringify(state));
  } catch {
    // Storage full or blocked: the server copy is the fallback.
  }
}

export function clearMeetingState(meetingId: string) {
  try {
    localStorage.removeItem(stateKey(meetingId));
  } catch {
    // Nothing to clear.
  }
}
