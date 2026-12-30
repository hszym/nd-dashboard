"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { Meeting } from "@/lib/meetings";
import { loadTeam, type TeamMember } from "@/lib/tasks";
import { useViewer } from "@/lib/viewer";
import DeleteMeetingButton from "@/components/DeleteMeetingButton";
import RestartMeetingButton from "@/components/RestartMeetingButton";

/** Prospect meetings: the salesperson's own, or everyone's for the deal team. */
export default function MeetingsPage() {
  const { caps, role, userId } = useViewer();
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(role === "sales");

  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.from("meetings").select("*").order("created_at", { ascending: false }),
      loadTeam(),
    ]).then(([m, t]) => {
      if (!live) return;
      if (m.error) setError(m.error.message);
      else setMeetings((m.data as Meeting[]) ?? []);
      setTeam(t);
    });
    return () => {
      live = false;
    };
  }, []);

  const who = (id: string) => team.find((m) => m.id === id)?.name ?? "—";
  const shown = (meetings ?? []).filter((m) => !onlyMine || m.sales_id === userId);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Meetings</h1>
          <p className="mt-1 text-sm text-slate-500">Prepare, present and follow up prospect meetings.</p>
        </div>
        <div className="flex items-center gap-2">
          {caps.canEditContent && (
            <Link
              href="/meetings/presentations"
              className="rounded-full bg-white/70 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-white"
            >
              Presentations
            </Link>
          )}
          {caps.seesAllInvestors && (
            <Link
              href="/followups"
              className="rounded-full bg-white/70 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-white"
            >
              Follow-ups
            </Link>
          )}
          <Link
            href="/meetings/new"
            className="rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
          >
            + Plan a meeting
          </Link>
        </div>
      </div>

      {role !== "sales" && (
        <label className="mb-4 flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
          Only my meetings
        </label>
      )}

      {error && <p className="rounded-2xl bg-red-500/10 p-4 text-sm text-red-700">{error}</p>}
      {!meetings && !error && <p className="py-16 text-center text-sm text-slate-500">Loading…</p>}
      {meetings && shown.length === 0 && (
        <div className="glass rounded-[2rem] p-10 text-center">
          <p className="font-medium text-slate-900">No meetings yet</p>
          <p className="mt-1 text-sm text-slate-500">Plan one to pick the deals you want to show a prospect.</p>
        </div>
      )}
      <ul className="space-y-3">
        {shown.map((m) => (
          <li key={m.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] px-5 py-3 hover:bg-white/75">
            <Link href={`/meetings/${m.id}`} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 py-1">
              <div>
                <p className="font-semibold text-slate-900">{m.prospect_name}</p>
                <p className="text-xs text-slate-500">
                  {m.case_ids.length} {m.case_ids.length === 1 ? "deal" : "deals"} · {who(m.sales_id)} ·{" "}
                  {new Date(m.held_at ?? m.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  m.status === "held" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                {m.status === "held" ? "Held" : "Planned"}
              </span>
            </Link>
            {m.status === "held" && (m.sales_id === userId || caps.canEditContent) && (
              <RestartMeetingButton
                meetingId={m.id}
                onRestarted={() =>
                  setMeetings((list) =>
                    (list ?? []).map((x) => (x.id === m.id ? { ...x, status: "planned", held_at: null } : x))
                  )
                }
              />
            )}
            {(m.sales_id === userId || caps.canEditContent) && (
              <DeleteMeetingButton
                meetingId={m.id}
                prospect={m.prospect_name}
                onDeleted={() => setMeetings((list) => (list ?? []).filter((x) => x.id !== m.id))}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
