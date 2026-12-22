"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { type Investor, investorName } from "@/lib/investors";
import { useViewer } from "@/lib/viewer";
import { asCase, useDeals } from "@/lib/use-deals";
import CaseLogo from "@/components/CaseLogo";

/** Plan a meeting: who is the prospect, then which deals to show them. */
export default function NewMeetingPage() {
  const router = useRouter();
  const { userId } = useViewer();
  const { deals, presentations, error: dealsError } = useDeals();
  const [lps, setLps] = useState<Investor[]>([]);
  const [prospect, setProspect] = useState("");
  const [investorId, setInvestorId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [addInvestor, setAddInvestor] = useState(true);
  const [kind, setKind] = useState<"company" | "individual">("company");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from("investors")
      .select("*")
      .order("updated_at", { ascending: false })
      .then(({ data }) => setLps((data as Investor[]) ?? []));
  }, []);

  const suggestions = useMemo(() => {
    const q = prospect.trim().toLowerCase();
    if (!q || investorId) return [];
    return lps.filter((l) => investorName(l).toLowerCase().includes(q)).slice(0, 6);
  }, [lps, prospect, investorId]);

  const ready = (id: string) => presentations[id]?.status === "approved";
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function create() {
    setSaving(true);
    setError(null);
    let linkedId = investorId;
    if (!linkedId && addInvestor) {
      const name = prospect.trim();
      const [first, ...rest] = name.split(/\s+/);
      const row =
        kind === "individual"
          ? { counterparty_type: "individual", first_name: first, last_name: rest.join(" ") || null }
          : { counterparty_type: "company", company_name: name };
      const inv = await supabase
        .from("investors")
        .insert({ ...row, email: contactEmail.trim() || null, sales_id: userId })
        .select("id")
        .single();
      if (inv.error || !inv.data) {
        setError(`Could not add them to the investor list: ${inv.error?.message ?? "unknown error"}`);
        setSaving(false);
        return;
      }
      linkedId = inv.data.id as string;
      if (kind === "company" && contactName.trim()) {
        await supabase.from("investor_contacts").insert({
          investor_id: linkedId,
          name: contactName.trim(),
          email: contactEmail.trim() || null,
        });
      }
    }
    const { data, error: err } = await supabase
      .from("meetings")
      .insert({ prospect_name: prospect.trim(), investor_id: linkedId, sales_id: userId, case_ids: picked })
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
              setInvestorId(null);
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
                      setProspect(investorName(l));
                      setInvestorId(l.id);
                    }}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-900">{investorName(l)}</span>
                    <span className="text-xs text-slate-400">In your investor list</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">
          {investorId
            ? "Linked to an investor already in the list: the recap updates their interest per deal."
            : "Pick a name from the list, or type a new one."}
        </p>
        {!investorId && prospect.trim() && (
          <div className="mt-3 max-w-md space-y-3 rounded-2xl bg-white/60 p-4 text-sm">
            <label className="flex items-center gap-2 text-slate-800">
              <input type="checkbox" checked={addInvestor} onChange={(e) => setAddInvestor(e.target.checked)} />
              Add “{prospect.trim()}” to the investor list
            </label>
            {addInvestor && (
              <>
                <div className="flex gap-2">
                  {(["company", "individual"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKind(k)}
                      aria-pressed={kind === k}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                        kind === k ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {k === "company" ? "Company" : "Individual"}
                    </button>
                  ))}
                </div>
                {kind === "company" && (
                  <input
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Contact person (optional)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                  />
                )}
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                />
                <p className="text-xs text-slate-500">
                  Legal details for the NDA can be completed later in Investors.
                </p>
              </>
            )}
          </div>
        )}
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
