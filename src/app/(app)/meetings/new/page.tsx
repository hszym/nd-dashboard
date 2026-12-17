"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, type Nda, ndaCounterpartyName } from "@/lib/supabase";
import { useViewer } from "@/lib/viewer";
import { asCase, useDeals } from "@/lib/use-deals";
import CaseLogo from "@/components/CaseLogo";

/** Plan a meeting: who is the prospect, then which deals to show them. */
export default function NewMeetingPage() {
  const router = useRouter();
  const { userId } = useViewer();
  const { deals, presentations, error: dealsError } = useDeals();
  const [lps, setLps] = useState<Nda[]>([]);
  const [prospect, setProspect] = useState("");
  const [ndaId, setNdaId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from("ndas")
      .select("*")
      .order("updated_at", { ascending: false })
      .then(({ data }) => setLps((data as Nda[]) ?? []));
  }, []);

  // The investor list has one row per deal; show each name once.
  const suggestions = useMemo(() => {
    const q = prospect.trim().toLowerCase();
    if (!q || ndaId) return [];
    const seen = new Set<string>();
    const out: Nda[] = [];
    for (const l of lps) {
      const name = ndaCounterpartyName(l);
      const key = name.toLowerCase();
      if (name === "—" || seen.has(key) || !key.includes(q)) continue;
      seen.add(key);
      out.push(l);
      if (out.length >= 6) break;
    }
    return out;
  }, [lps, prospect, ndaId]);

  const ready = (id: string) => presentations[id]?.status === "approved";
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function create() {
    setSaving(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("meetings")
      .insert({ prospect_name: prospect.trim(), nda_id: ndaId, sales_id: userId, case_ids: picked })
      .select("id")
      .single();
    if (err || !data) {
      setError(err?.message ?? "Could not create the meeting.");
      setSaving(false);
      return;
    }
    router.push(`/meetings/${data.id}`);
  }

  const canCreate = prospect.trim().length > 0 && picked.length > 0 && !saving;

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Plan a meeting</h1>

      <section className="mt-6">
        <h2 className="text-sm font-semibold text-slate-900">1. The prospect</h2>
        <div className="relative mt-2 max-w-md">
          <input
            value={prospect}
            onChange={(e) => {
              setProspect(e.target.value);
              setNdaId(null);
            }}
            placeholder="Name of the prospect or company"
            className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm focus:border-slate-400 focus:outline-none"
          />
          {suggestions.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
              {suggestions.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setProspect(ndaCounterpartyName(l));
                      setNdaId(l.id);
                    }}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-900">{ndaCounterpartyName(l)}</span>
                    <span className="text-xs text-slate-400">In your investor list</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">
          {ndaId ? "Linked to an investor already in the list." : "Pick a name from the list, or type a new one."}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold text-slate-900">2. The deals to show</h2>
        {dealsError && <p className="mt-2 text-sm text-red-700">{dealsError}</p>}
        {!deals && !dealsError && <p className="py-8 text-sm text-slate-500">Loading…</p>}
        <ul className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-3">
          {(deals ?? []).map((d) => {
            const p = presentations[d.id];
            const ok = ready(d.id);
            const order = picked.indexOf(d.id) + 1;
            return (
              <li key={d.id}>
                <button
                  type="button"
                  disabled={!ok}
                  onClick={() => toggle(d.id)}
                  aria-pressed={order > 0}
                  className={`glass relative flex h-full w-full flex-col gap-3 rounded-[1.5rem] p-4 text-left transition ${
                    ok ? "hover:bg-white/80" : "cursor-not-allowed opacity-60"
                  } ${order > 0 ? "ring-2 ring-slate-900" : ""}`}
                >
                  <div className="flex items-center gap-3">
                    <CaseLogo project={asCase(d)} className="h-12 w-12 shrink-0 rounded-xl shadow" monogramClassName="text-lg" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{d.name}</p>
                      <p className="truncate text-xs text-slate-500">{d.sector ?? "—"}</p>
                    </div>
                  </div>
                  {ok ? (
                    <p className="line-clamp-2 text-xs text-slate-600">{p?.pitch}</p>
                  ) : (
                    <span className="w-fit rounded-full bg-slate-900/10 px-2.5 py-1 text-xs font-medium text-slate-600">
                      To come
                    </span>
                  )}
                  {order > 0 && (
                    <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                      {order}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
      <div className="mt-8 flex items-center gap-3">
        <button
          type="button"
          disabled={!canCreate}
          onClick={create}
          className="rounded-full bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-40"
        >
          {saving ? "Creating…" : "Prepare the meeting"}
        </button>
        <span className="text-xs text-slate-500">
          {picked.length} {picked.length === 1 ? "deal" : "deals"} selected. The number is the order on screen.
        </span>
      </div>
    </div>
  );
}
