"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { Investor } from "@/lib/investors";
import {
  FOLLOWUP_STATUSES,
  INTEREST_LEVELS,
  type FollowupStatus,
  type Meeting,
  type MeetingInterest,
} from "@/lib/meetings";
import { loadTeam, type TeamMember } from "@/lib/tasks";
import { useDeals } from "@/lib/use-deals";
import { useViewer } from "@/lib/viewer";
import AssigneeSelect from "@/components/AssigneeSelect";

type Filter = "open" | "done" | "all";

/**
 * What came out of prospect meetings: the deals each prospect was interested in, for the
 * support team to follow up (who is on it, and whether it is done).
 */
export default function FollowupsPage() {
  const { caps, userId } = useViewer();
  const { deals } = useDeals();
  const [rows, setRows] = useState<MeetingInterest[] | null>(null);
  const [meetings, setMeetings] = useState<Record<string, Meeting>>({});
  const [lps, setLps] = useState<Record<string, Investor>>({});
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [filter, setFilter] = useState<Filter>("open");
  const [mine, setMine] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [i, t] = await Promise.all([
      supabase
        .from("meeting_interests")
        .select("*")
        .in("level", ["interested", "maybe"])
        .order("created_at", { ascending: false }),
      loadTeam(),
    ]);
    if (i.error) {
      setError(i.error.message);
      return;
    }
    const list = (i.data as MeetingInterest[]) ?? [];
    setRows(list);
    setTeam(t);
    const ids = [...new Set(list.map((r) => r.meeting_id))];
    if (ids.length === 0) return;
    const m = await supabase.from("meetings").select("*").in("id", ids);
    const ms = (m.data as Meeting[]) ?? [];
    setMeetings(Object.fromEntries(ms.map((x) => [x.id, x])));
    const investorIds = ms.map((x) => x.investor_id).filter((x): x is string => Boolean(x));
    if (investorIds.length) {
      const n = await supabase.from("investors").select("*").in("id", investorIds);
      setLps(Object.fromEntries(((n.data as Investor[]) ?? []).map((x) => [x.id, x])));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function update(row: MeetingInterest, patch: Partial<MeetingInterest>) {
    const full = {
      ...patch,
      ...(patch.followup_status ? { followup_done_at: patch.followup_status === "done" ? new Date().toISOString() : null } : {}),
      updated_at: new Date().toISOString(),
    };
    setRows((prev) => prev?.map((r) => (r.id === row.id ? { ...r, ...full } : r)) ?? prev);
    const { error: err } = await supabase.from("meeting_interests").update(full).eq("id", row.id);
    if (err) {
      setError(err.message);
      load();
    }
  }

  const grouped = useMemo(() => {
    const shown = (rows ?? []).filter(
      (r) =>
        (filter === "all" || (filter === "done" ? r.followup_status === "done" : r.followup_status !== "done")) &&
        (!mine || r.assignee_id === userId)
    );
    const by = new Map<string, MeetingInterest[]>();
    for (const r of shown) by.set(r.meeting_id, [...(by.get(r.meeting_id) ?? []), r]);
    return [...by.entries()];
  }, [rows, filter, mine, userId]);

  const who = (id: string | null) => team.find((m) => m.id === id)?.name ?? "—";
  const dealOf = (id: string) => deals?.find((d) => d.id === id);

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/meetings" className="text-sm text-slate-500 hover:text-slate-800">
        ← Meetings
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Follow-ups</h1>
      <p className="mt-1 text-sm text-slate-500">Deals prospects were interested in, to follow up.</p>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {(["open", "done", "all"] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`rounded-full px-4 py-1.5 text-sm font-medium capitalize ${
              filter === f ? "bg-slate-900 text-white" : "bg-white/70 text-slate-700 hover:bg-white"
            }`}
          >
            {f}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          Assigned to me
        </label>
      </div>

      {error && <p className="mt-4 rounded-2xl bg-red-500/10 p-3 text-sm text-red-700">{error}</p>}
      {!rows && !error && <p className="py-16 text-center text-sm text-slate-500">Loading…</p>}
      {rows && grouped.length === 0 && (
        <div className="glass mt-6 rounded-[2rem] p-10 text-center text-sm text-slate-500">Nothing to follow up here.</div>
      )}

      <div className="mt-6 space-y-5">
        {grouped.map(([meetingId, items]) => {
          const m = meetings[meetingId];
          const lp = m?.investor_id ? lps[m.investor_id] : undefined;
          return (
            <section key={meetingId} className="glass rounded-[1.75rem] p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-slate-900">{m?.prospect_name ?? "Meeting"}</h2>
                  <p className="text-xs text-slate-500">
                    Met by {who(m?.sales_id ?? null)}
                    {m?.held_at && ` · ${new Date(m.held_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`}
                    {lp?.email && (
                      <>
                        {" · "}
                        <a href={`mailto:${lp.email}`} className="underline">
                          {lp.email}
                        </a>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Link href={`/meetings/${meetingId}`} className="text-xs text-slate-500 underline">
                    Open the meeting
                  </Link>
                  <Link
                    href={`/meetings/${meetingId}/followup`}
                    className="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                  >
                    Write follow-up email
                  </Link>
                </div>
              </div>
              {m?.notes && <p className="mt-2 text-sm text-slate-600">{m.notes}</p>}

              <ul className="mt-4 divide-y divide-slate-900/10">
                {items.map((r) => {
                  const d = dealOf(r.case_id);
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900">
                          {d ? (
                            <Link href={`/cases/${d.slug}`} className="hover:underline">
                              {d.name}
                            </Link>
                          ) : (
                            "Deal"
                          )}{" "}
                          <span
                            className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              r.level === "interested" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {INTEREST_LEVELS.find((l) => l.value === r.level)?.label}
                          </span>
                        </p>
                        {r.note && <p className="mt-0.5 text-xs text-slate-600">{r.note}</p>}
                      </div>
                      <AssigneeSelect
                        team={team}
                        value={r.assignee_id}
                        disabled={!caps.canEditContent}
                        onChange={(v) => update(r, { assignee_id: v })}
                      />
                      <select
                        value={r.followup_status}
                        disabled={!caps.canEditContent}
                        onChange={(e) => update(r, { followup_status: e.target.value as FollowupStatus })}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-slate-400 focus:outline-none disabled:opacity-50"
                      >
                        {FOLLOWUP_STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
