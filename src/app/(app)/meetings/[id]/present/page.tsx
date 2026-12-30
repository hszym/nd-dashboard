"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  loadPresentationHtml,
  prepareSandboxHtml,
  readMeetingState,
  writeMeetingState,
  type Meeting,
  type MeetingLocalState,
} from "@/lib/meetings";
import { asCase, useDeals, type DealLite } from "@/lib/use-deals";
import CaseLogo from "@/components/CaseLogo";

const BAR = 56; // px kept free at the bottom for the bar (the brief reserves the same)
const ANIM_MS = 450;

type Phase = "closed" | "opening" | "open" | "closing";
type Rect = { top: number; left: number; width: number; height: number };

/**
 * The meeting itself: an overview of the chosen deals; tapping one zooms into that deal's own
 * presentation, which runs in a sandbox with no network access. The bar at the bottom is the
 * dashboard's: back to the overview, a discreet bookmark, and ending the meeting.
 */
export default function PresentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { deals, presentations } = useDeals();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [html, setHtml] = useState<Record<string, string | null>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("closed");
  const [rect, setRect] = useState<Rect | null>(null);
  const [online, setOnline] = useState(true);
  const [flagged, setFlagged] = useState<string[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [waitingToEnd, setWaitingToEnd] = useState(false);
  const tiles = useRef<Record<string, HTMLButtonElement | null>>({});
  const local = useRef<MeetingLocalState | null>(null);
  const syncing = useRef(false);

  const chosen = (meeting?.case_ids ?? [])
    .map((cid) => deals?.find((d) => d.id === cid))
    .filter((d): d is DealLite => d !== undefined);

  // The meeting, and the bookmarks already on the server.
  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.from("meetings").select("*").eq("id", id).maybeSingle(),
      supabase.from("meeting_interests").select("case_id").eq("meeting_id", id),
    ]).then(([m, i]) => {
      if (!live || !m.data) return;
      setMeeting(m.data as Meeting);
      local.current = readMeetingState(id);
      const server = ((i.data ?? []) as { case_id: string }[]).map((x) => x.case_id);
      // A meeting restarted from another device: forget this one's old "End meeting".
      if ((m.data as Meeting).status === "planned" && local.current.ended && !local.current.dirty) {
        local.current = { ...local.current, ended: false };
        writeMeetingState(id, local.current);
      }
      const mine = local.current;
      setFlagged([...new Set([...server, ...mine.flagged])].filter((c) => !mine.unflagged.includes(c)));
    });
    return () => {
      live = false;
    };
  }, [id]);

  // Everything the meeting needs: from the device when it is there, else from the server.
  useEffect(() => {
    if (!meeting || Object.keys(presentations).length === 0) return;
    let live = true;
    (async () => {
      for (const cid of meeting.case_ids) {
        const r = await loadPresentationHtml(cid, presentations[cid]?.version ?? null);
        if (!live) return;
        setHtml((h) => ({ ...h, [cid]: r?.html ?? null }));
      }
    })();
    return () => {
      live = false;
    };
  }, [meeting, presentations]);

  // Writes what happened to the server; keeps it on the device until that works.
  const sync = useCallback(async () => {
    const st = local.current;
    if (!st || syncing.current || !navigator.onLine) return;
    if (!st.dirty && !st.ended) return;
    syncing.current = true;
    try {
      const now = new Date().toISOString();
      const m = await supabase.from("meetings").select("shown_case_ids").eq("id", id).maybeSingle();
      if (m.error) throw m.error;
      const shown = [...new Set([...((m.data?.shown_case_ids as string[]) ?? []), ...st.shown])];
      const patch: Record<string, unknown> = { shown_case_ids: shown, updated_at: now };
      if (st.ended) {
        patch.status = "held";
        patch.held_at = now;
      }
      const up = await supabase.from("meetings").update(patch).eq("id", id);
      if (up.error) throw up.error;
      if (st.flagged.length) {
        const r = await supabase.from("meeting_interests").upsert(
          st.flagged.map((c) => ({ meeting_id: id, case_id: c, level: "interested" })),
          { onConflict: "meeting_id,case_id", ignoreDuplicates: true }
        );
        if (r.error) throw r.error;
      }
      if (st.unflagged.length) {
        const r = await supabase
          .from("meeting_interests")
          .delete()
          .eq("meeting_id", id)
          .eq("level", "interested")
          .in("case_id", st.unflagged);
        if (r.error) throw r.error;
      }
      const next = { ...st, unflagged: [], dirty: false };
      local.current = next;
      writeMeetingState(id, next);
      if (st.ended) router.push(`/meetings/${id}`);
    } catch {
      // Stays on the device; the next sync tries again.
    } finally {
      syncing.current = false;
    }
  }, [id, router]);

  const change = useCallback(
    (fn: (s: MeetingLocalState) => MeetingLocalState) => {
      const next = { ...fn(local.current ?? readMeetingState(id)), dirty: true };
      local.current = next;
      writeMeetingState(id, next);
      void sync();
    },
    [id, sync]
  );

  // Connection, screen wake lock and keyboard.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser's connection state
    setOnline(navigator.onLine);
    const on = () => {
      setOnline(true);
      void sync();
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      lock?.release().catch(() => {});
    };
  }, [sync]);

  const openDeal = useCallback(
    (cid: string) => {
      const el = tiles.current[cid];
      if (!el || phase !== "closed") return;
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
      setOpen(cid);
      setPhase("opening");
      requestAnimationFrame(() => requestAnimationFrame(() => setPhase("open")));
      change((s) => ({ ...s, shown: s.shown.includes(cid) ? s.shown : [...s.shown, cid] }));
    },
    [phase, change]
  );

  const closeDeal = useCallback(() => {
    if (phase !== "open" || !open) return;
    const el = tiles.current[open];
    if (el) {
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    }
    setPhase("closing");
    setTimeout(() => {
      setOpen(null);
      setPhase("closed");
    }, ANIM_MS);
  }, [phase, open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDeal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeDeal]);

  function toggleFlag(cid: string) {
    const on = !flagged.includes(cid);
    setFlagged((f) => (on ? [...f, cid] : f.filter((x) => x !== cid)));
    change((s) => ({
      ...s,
      flagged: on ? [...new Set([...s.flagged, cid])] : s.flagged.filter((x) => x !== cid),
      unflagged: on ? s.unflagged.filter((x) => x !== cid) : [...new Set([...s.unflagged, cid])],
    }));
  }

  function end() {
    if (!confirmEnd) {
      setConfirmEnd(true);
      setTimeout(() => setConfirmEnd(false), 4000);
      return;
    }
    change((s) => ({ ...s, ended: true }));
    if (!navigator.onLine) setWaitingToEnd(true);
  }

  if (!meeting || !deals) {
    return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950 text-sm text-slate-400">Loading…</div>;
  }

  const openDealInfo = chosen.find((d) => d.id === open);
  const cols = chosen.length <= 3 ? Math.max(chosen.length, 1) : chosen.length === 4 ? 2 : 3;
  const expanded = phase === "open";
  const overlayStyle: React.CSSProperties =
    expanded || !rect
      ? { top: 0, left: 0, width: "100vw", height: `calc(100dvh - ${BAR}px)`, borderRadius: 0 }
      : { top: rect.top, left: rect.left, width: rect.width, height: rect.height, borderRadius: 28 };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-950 text-white select-none">
      {/* Overview */}
      <div
        className="absolute inset-x-0 top-0 flex flex-col items-center justify-center overflow-y-auto px-6 py-8"
        style={{
          bottom: BAR,
          backgroundImage:
            "radial-gradient(60% 50% at 20% 10%, rgba(148,163,184,0.18), transparent 70%), radial-gradient(50% 50% at 85% 90%, rgba(100,116,139,0.2), transparent 70%)",
        }}
      >
        <p className="text-xs uppercase tracking-[0.3em] text-slate-400">Prepared for</p>
        <h1 className="mt-2 text-center text-3xl font-semibold tracking-tight sm:text-4xl">{meeting.prospect_name}</h1>
        <ul
          className="mt-10 grid w-full max-w-6xl gap-5"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {chosen.map((d) => {
            const missing = html[d.id] === null;
            const primary = d.brand_colors?.[0]?.hex;
            return (
              <li key={d.id}>
                <button
                  type="button"
                  ref={(el) => {
                    tiles.current[d.id] = el;
                  }}
                  disabled={html[d.id] === undefined || missing}
                  onClick={() => openDeal(d.id)}
                  className="group relative flex h-full min-h-48 w-full flex-col items-start gap-4 overflow-hidden rounded-[1.75rem] border border-white/10 bg-white/[0.06] p-6 text-left backdrop-blur-xl transition hover:bg-white/10 disabled:opacity-50"
                >
                  <span
                    aria-hidden
                    className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full opacity-30 blur-3xl"
                    style={{ backgroundColor: primary ?? "#94a3b8" }}
                  />
                  <CaseLogo project={asCase(d)} className="relative h-16 w-16 shrink-0 rounded-2xl shadow-lg" monogramClassName="text-2xl" />
                  <div className="relative">
                    <h2 className="text-xl font-semibold tracking-tight">{d.name}</h2>
                    <p className="mt-1 line-clamp-3 text-sm text-slate-300">{presentations[d.id]?.pitch}</p>
                  </div>
                  <span className="relative mt-auto text-xs text-slate-400">
                    {missing ? "Not available on this device" : html[d.id] === undefined ? "Loading…" : "Tap to open"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* The deal's own presentation, zooming out of its tile */}
      {open && (
        <div
          className="absolute z-10 overflow-hidden bg-slate-900 shadow-2xl"
          style={{
            ...overlayStyle,
            transition: `top ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1), left ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1), width ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1), height ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1), border-radius ${ANIM_MS}ms`,
          }}
        >
          {html[open] && (
            <iframe
              title={openDealInfo?.name ?? "Presentation"}
              sandbox="allow-scripts"
              srcDoc={prepareSandboxHtml(html[open] as string)}
              className="h-full w-full border-0 bg-white transition-opacity duration-300"
              style={{ opacity: expanded ? 1 : 0 }}
            />
          )}
        </div>
      )}

      {/* The dashboard's bar */}
      <div
        className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-white/10 bg-slate-950/95 px-4"
        style={{ height: BAR }}
      >
        <div className="flex min-w-0 items-center gap-3">
          {open ? (
            <button
              type="button"
              onClick={closeDeal}
              className="rounded-full bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20"
            >
              ← Overview
            </button>
          ) : (
            <span className="truncate text-sm text-slate-400">Choose a deal to open</span>
          )}
          {openDealInfo && <span className="hidden truncate text-sm text-slate-300 sm:inline">{openDealInfo.name}</span>}
        </div>
        <div className="flex items-center gap-2">
          {!online && (
            <span className="rounded-full bg-amber-400/20 px-3 py-1 text-xs text-amber-200">
              Offline · saved on this device
            </span>
          )}
          {waitingToEnd && (
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200">
              Will close when you are back online
            </span>
          )}
          {open && (
            <button
              type="button"
              onClick={() => toggleFlag(open)}
              aria-pressed={flagged.includes(open)}
              aria-label={flagged.includes(open) ? "Remove the bookmark" : "Bookmark this deal"}
              className={`flex h-10 w-10 items-center justify-center rounded-full text-lg ${
                flagged.includes(open) ? "bg-white/25 text-white" : "bg-white/5 text-slate-500 hover:bg-white/10"
              }`}
            >
              {flagged.includes(open) ? "★" : "☆"}
            </button>
          )}
          <button
            type="button"
            onClick={end}
            className={`rounded-full px-4 py-2 text-sm font-medium ${
              confirmEnd ? "bg-red-500 text-white" : "bg-white/5 text-slate-400 hover:bg-white/10"
            }`}
          >
            {confirmEnd ? "Tap again to end" : "End"}
          </button>
        </div>
      </div>
    </div>
  );
}
