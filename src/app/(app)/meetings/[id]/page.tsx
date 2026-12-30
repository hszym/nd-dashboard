"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import DeleteMeetingButton from "@/components/DeleteMeetingButton";
import ShareLinkButton from "@/components/ShareLinkButton";
import RestartMeetingButton from "@/components/RestartMeetingButton";
import { type Investor, investorName } from "@/lib/investors";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  INTEREST_LEVELS,
  cacheGet,
  clearMeetingState,
  loadPresentationHtml,
  type InterestLevel,
  type Meeting,
  type MeetingInterest,
} from "@/lib/meetings";
import { asCase, useDeals } from "@/lib/use-deals";
import { useViewer } from "@/lib/viewer";
import CaseLogo from "@/components/CaseLogo";

type Cached = Record<string, "yes" | "no" | "busy">;

/** A meeting: before it, prepare and download; after it, record who was interested in what. */
export default function MeetingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { deals, presentations } = useDeals();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [interests, setInterests] = useState<MeetingInterest[]>([]);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      supabase.from("meetings").select("*").eq("id", id).maybeSingle(),
      supabase.from("meeting_interests").select("*").eq("meeting_id", id),
    ]);
    if (!m.data) {
      setNotFound(true);
      return;
    }
    setMeeting(m.data as Meeting);
    setInterests((i.data as MeetingInterest[]) ?? []);
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  if (notFound) return <p className="py-24 text-center text-sm text-slate-500">Meeting not found.</p>;
  if (!meeting || !deals) return <p className="py-24 text-center text-sm text-slate-500">Loading…</p>;

  const chosen = meeting.case_ids.map((cid) => deals.find((d) => d.id === cid)).filter((d) => d !== undefined);

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/meetings" className="text-sm text-slate-500 hover:text-slate-800">
          ← Meetings
        </Link>
        <div className="flex flex-wrap items-center gap-1">
          {meeting.status === "held" && <RestartMeetingButton meetingId={meeting.id} onRestarted={load} />}
          <DeleteMeetingButton
            meetingId={meeting.id}
            prospect={meeting.prospect_name}
            onDeleted={() => router.replace("/meetings")}
          />
        </div>
      </div>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{meeting.prospect_name}</h1>
      <p className="mt-1 text-sm text-slate-500">
        {meeting.status === "held" ? "Meeting held. Record what they thought." : "Planned meeting."}
      </p>

      <InvestorLinkPanel meeting={meeting} onChange={load} />
      <ShareLinkButton meetingId={meeting.id} caseIds={meeting.case_ids} />

      {meeting.status === "planned" ? (
        <Prepare meeting={meeting} deals={chosen} presentations={presentations} onChange={load} />
      ) : (
        <Recap meeting={meeting} deals={chosen} interests={interests} onSaved={load} />
      )}
    </div>
  );
}

/** Which investor this meeting is with: pick one from the list, or add the prospect as a new one. */
function InvestorLinkPanel({ meeting, onChange }: { meeting: Meeting; onChange: () => void }) {
  const { userId } = useViewer();
  const [current, setCurrent] = useState<Investor | null>(null);
  const [all, setAll] = useState<Investor[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    supabase
      .from("investors")
      .select("*")
      .order("updated_at", { ascending: false })
      .then(({ data }) => {
        if (!live) return;
        const list = (data as Investor[]) ?? [];
        setAll(list);
        setCurrent(list.find((x) => x.id === meeting.investor_id) ?? null);
      });
    return () => {
      live = false;
    };
  }, [meeting.investor_id]);

  async function link(investorId: string | null) {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from("meetings").update({ investor_id: investorId }).eq("id", meeting.id);
    setBusy(false);
    if (err) return setError(err.message);
    setEditing(false);
    onChange();
  }

  async function addNew() {
    setBusy(true);
    setError(null);
    const name = meeting.prospect_name.trim();
    const inv = await supabase
      .from("investors")
      .insert({ counterparty_type: "company", company_name: name, sales_id: userId })
      .select("id")
      .single();
    if (inv.error || !inv.data) {
      setBusy(false);
      return setError(inv.error?.message ?? "Could not add the investor.");
    }
    await link(inv.data.id as string);
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      {meeting.investor_id && current && !editing ? (
        <>
          <span className="text-slate-500">Investor:</span>
          <Link href="/investors" className="font-medium text-slate-900 underline">
            {investorName(current)}
          </Link>
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-slate-500 hover:text-slate-800">
            Change
          </button>
        </>
      ) : !editing && !meeting.investor_id ? (
        <>
          <span className="text-slate-500">Not linked to an investor.</span>
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-medium text-slate-800 underline">
            Link or add
          </button>
        </>
      ) : null}
      {editing && (
        <>
          <select
            disabled={busy}
            defaultValue=""
            onChange={(e) => e.target.value && link(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          >
            <option value="">Choose an existing investor…</option>
            {all.map((i) => (
              <option key={i.id} value={i.id}>
                {investorName(i)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={addNew}
            className="rounded-full bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-40"
          >
            Add “{meeting.prospect_name}” as new
          </button>
          {meeting.investor_id && (
            <button type="button" disabled={busy} onClick={() => link(null)} className="text-xs text-slate-500 hover:text-slate-800">
              Unlink
            </button>
          )}
          <button type="button" onClick={() => setEditing(false)} className="text-xs text-slate-500 hover:text-slate-800">
            Cancel
          </button>
        </>
      )}
      {error && <span className="text-xs text-red-700">{error}</span>}
    </div>
  );
}

type Deals = NonNullable<ReturnType<typeof useDeals>["deals"]>;

function Prepare({
  meeting,
  deals,
  presentations,
  onChange,
}: {
  meeting: Meeting;
  deals: Deals;
  presentations: ReturnType<typeof useDeals>["presentations"];
  onChange: () => void;
}) {
  const [cached, setCached] = useState<Cached>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const check = useCallback(async () => {
    const out: Cached = {};
    for (const d of deals) {
      const c = await cacheGet(d.id);
      out[d.id] = c && c.version === presentations[d.id]?.version ? "yes" : "no";
    }
    setCached(out);
  }, [deals, presentations]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the device's own storage
    check();
  }, [check]);

  async function download() {
    setBusy(true);
    setMessage(null);
    let failed = 0;
    for (const d of deals) {
      setCached((c) => ({ ...c, [d.id]: "busy" }));
      const r = await loadPresentationHtml(d.id, presentations[d.id]?.version ?? null);
      if (!r || r.version !== presentations[d.id]?.version) failed++;
    }
    await check();
    setBusy(false);
    setMessage(
      failed === 0
        ? "Saved on this device. Start the meeting while you are online; it keeps working if the wifi drops."
        : `${failed} presentation${failed === 1 ? "" : "s"} could not be saved. Check the connection and try again.`
    );
  }

  async function move(index: number, by: -1 | 1) {
    const next = [...meeting.case_ids];
    const j = index + by;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    await supabase.from("meetings").update({ case_ids: next, updated_at: new Date().toISOString() }).eq("id", meeting.id);
    onChange();
  }

  async function remove(cid: string) {
    await supabase
      .from("meetings")
      .update({ case_ids: meeting.case_ids.filter((x) => x !== cid), updated_at: new Date().toISOString() })
      .eq("id", meeting.id);
    onChange();
  }

  const allSaved = deals.length > 0 && deals.every((d) => cached[d.id] === "yes");

  return (
    <>
      <ul className="mt-6 space-y-3">
        {deals.map((d, i) => (
          <li key={d.id} className="glass flex items-center gap-4 rounded-[1.5rem] p-4">
            <span className="w-5 text-center text-sm font-semibold text-slate-400">{i + 1}</span>
            <CaseLogo project={asCase(d)} className="h-12 w-12 shrink-0 rounded-xl shadow" monogramClassName="text-lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-slate-900">{d.name}</p>
              <p className="truncate text-xs text-slate-500">{presentations[d.id]?.pitch ?? "Presentation to come"}</p>
            </div>
            <span
              className={`hidden rounded-full px-2.5 py-1 text-xs font-medium sm:inline ${
                cached[d.id] === "yes" ? "bg-emerald-100 text-emerald-800" : "bg-slate-900/10 text-slate-600"
              }`}
            >
              {cached[d.id] === "yes" ? "On this device" : cached[d.id] === "busy" ? "Saving…" : "Not saved"}
            </span>
            <div className="flex items-center gap-1 text-slate-500">
              <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="rounded-full px-2 py-1 hover:bg-white/70">↑</button>
              <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="rounded-full px-2 py-1 hover:bg-white/70">↓</button>
              <button type="button" aria-label="Remove" onClick={() => remove(d.id)} className="rounded-full px-2 py-1 hover:bg-white/70">✕</button>
            </div>
          </li>
        ))}
      </ul>
      {deals.length === 0 && <p className="mt-6 text-sm text-slate-500">No deals left in this meeting.</p>}

      {message && <p className="mt-4 text-sm text-slate-600">{message}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || deals.length === 0}
          onClick={download}
          className="rounded-full bg-white/80 px-5 py-2.5 text-sm font-medium text-slate-900 hover:bg-white disabled:opacity-40"
        >
          {busy ? "Saving…" : allSaved ? "Saved on this device · refresh" : "Download for the meeting"}
        </button>
        <Link
          href={`/meetings/${meeting.id}/present`}
          aria-disabled={deals.length === 0}
          className={`rounded-full bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-700 ${
            deals.length === 0 ? "pointer-events-none opacity-40" : ""
          }`}
        >
          Start the meeting
        </Link>
      </div>
    </>
  );
}

function Recap({
  meeting,
  deals,
  interests,
  onSaved,
}: {
  meeting: Meeting;
  deals: Deals;
  interests: MeetingInterest[];
  onSaved: () => void;
}) {
  const { caps } = useViewer();
  const [levels, setLevels] = useState<Record<string, InterestLevel | null>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState(meeting.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Start from what was recorded during the meeting (the bookmarks).
    /* eslint-disable react-hooks/set-state-in-effect -- seeds the form from loaded data */
    setLevels(Object.fromEntries(interests.map((i) => [i.case_id, i.level])));
    setNotes(Object.fromEntries(interests.map((i) => [i.case_id, i.note ?? ""])));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [interests]);

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const now = new Date().toISOString();
    const keep = deals.filter((d) => levels[d.id]);
    const drop = deals.filter((d) => !levels[d.id] && interests.some((i) => i.case_id === d.id));

    if (keep.length) {
      const { error: err } = await supabase.from("meeting_interests").upsert(
        keep.map((d) => ({
          meeting_id: meeting.id,
          case_id: d.id,
          level: levels[d.id],
          note: notes[d.id]?.trim() || null,
          updated_at: now,
        })),
        { onConflict: "meeting_id,case_id" }
      );
      if (err) return fail(err.message);
    }
    if (drop.length) {
      const { error: err } = await supabase
        .from("meeting_interests")
        .delete()
        .eq("meeting_id", meeting.id)
        .in("case_id", drop.map((d) => d.id));
      if (err) return fail(err.message);
    }
    const { error: err } = await supabase
      .from("meetings")
      .update({ notes: general.trim() || null, updated_at: now })
      .eq("id", meeting.id);
    if (err) return fail(err.message);
    clearMeetingState(meeting.id);
    setSaving(false);
    setSaved(true);
    onSaved();

    function fail(message: string) {
      setError(message);
      setSaving(false);
    }
  }

  const followups = deals.filter((d) => levels[d.id] === "interested" || levels[d.id] === "maybe").length;

  return (
    <>
      <ul className="mt-6 space-y-3">
        {deals.map((d) => {
          const shown = meeting.shown_case_ids.includes(d.id);
          return (
            <li key={d.id} className="glass rounded-[1.5rem] p-4">
              <div className="flex items-center gap-4">
                <CaseLogo project={asCase(d)} className="h-12 w-12 shrink-0 rounded-xl shadow" monogramClassName="text-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{d.name}</p>
                  <p className="text-xs text-slate-500">{shown ? "Shown" : "Not opened"}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {INTEREST_LEVELS.map((l) => (
                  <button
                    key={l.value}
                    type="button"
                    aria-pressed={levels[d.id] === l.value}
                    onClick={() => setLevels((s) => ({ ...s, [d.id]: s[d.id] === l.value ? null : l.value }))}
                    className={`rounded-full px-4 py-1.5 text-sm font-medium ${
                      levels[d.id] === l.value ? "bg-slate-900 text-white" : "bg-white/70 text-slate-700 hover:bg-white"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              {levels[d.id] && (
                <input
                  value={notes[d.id] ?? ""}
                  onChange={(e) => setNotes((s) => ({ ...s, [d.id]: e.target.value }))}
                  placeholder="What did they say or ask for? (optional)"
                  className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                />
              )}
            </li>
          );
        })}
      </ul>

      <label className="mt-6 block text-sm font-medium text-slate-900">
        Notes on the meeting
        <textarea
          value={general}
          onChange={(e) => setGeneral(e.target.value)}
          rows={3}
          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal focus:border-slate-400 focus:outline-none"
        />
      </label>

      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="rounded-full bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save and send to follow-up"}
        </button>
        {interests.some((i) => i.level !== "not") && (
          <Link
            href={`/meetings/${meeting.id}/followup`}
            className="rounded-full bg-white/80 px-5 py-2.5 text-sm font-medium text-slate-900 hover:bg-white"
          >
            Write follow-up email
          </Link>
        )}
        <p className="text-xs text-slate-500">
          {saved
            ? `Saved. ${followups} follow-up${followups === 1 ? "" : "s"} for the support team.`
            : `${followups} deal${followups === 1 ? "" : "s"} will go to the support team's follow-up list.`}
          {caps.seesAllInvestors && saved && (
            <>
              {" "}
              <Link href="/followups" className="underline">
                Open follow-ups
              </Link>
            </>
          )}
        </p>
      </div>
    </>
  );
}
