"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, Case, Nda, Tier, TIERS } from "@/lib/supabase";
import { useViewer } from "@/lib/viewer";
import {
  createInvestor,
  Investor,
  InvestorContact,
  InvestorInterest,
  InvestorLink,
  investorName,
  investorToLpValues,
  LinkState,
  linkState,
  missingNdaFields,
} from "@/lib/investors";
import { emptyLpValues, LpValues, validateLp } from "@/lib/lp";
import { loadSales, TeamMember } from "@/lib/tasks";
import CaseLogo from "@/components/CaseLogo";
import CoverageCheck from "@/components/CoverageCheck";
import InvestorSheet, { ClientDoc, Deal, Readiness, ReadinessBadge } from "@/components/InvestorSheet";
import LpFields, { LpField, LpSection } from "@/components/LpFields";
import Sheet from "@/components/Sheet";

type Filter = "" | "missing" | "ready" | "signed" | "link";

const LINK_LABEL: Record<LinkState, string | null> = {
  none: null,
  sent: "Link sent",
  opened: "Link opened",
  submitted: "Details received",
  expired: "Link expired",
};

/**
 * Investors: a light CRM. One row per investor (a company or an individual) with the people
 * under it, where each stands on the NDA, and its interest in every deal. Editors and ND see
 * everyone's (with a "Mine" filter); a salesperson sees only their own.
 */
export default function InvestorsPage() {
  const { caps, role, userId } = useViewer();
  const [investors, setInvestors] = useState<Investor[] | null>(null);
  const [contacts, setContacts] = useState<InvestorContact[]>([]);
  const [ndas, setNdas] = useState<Nda[]>([]);
  const [interests, setInterests] = useState<InvestorInterest[]>([]);
  const [links, setLinks] = useState<InvestorLink[]>([]);
  const [deals, setDeals] = useState<Record<string, Deal>>({});
  const [docs, setDocs] = useState<ClientDoc[]>([]);
  const [sales, setSales] = useState<TeamMember[]>([]);
  const [query, setQuery] = useState("");
  const [deal, setDeal] = useState("");
  const [filter, setFilter] = useState<Filter>("");
  const [onlyMine, setOnlyMine] = useState(role === "sales");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [inv, con, nda, int, lnk, c, d] = await Promise.all([
      supabase.from("investors").select("*").order("updated_at", { ascending: false }),
      supabase.from("investor_contacts").select("*").order("created_at"),
      supabase.from("ndas").select("*"),
      supabase.from("investor_interests").select("*"),
      supabase.from("lp_requests").select("*").not("investor_id", "is", null),
      supabase.from("cases").select("id, slug, name, logo_url, brand_colors, stage").order("name"),
      // Client documents only: never the internal Case Review.
      supabase.from("documents").select("id, case_id, type, file_url, mirror_path").neq("type", "Case Review"),
    ]);
    const failed = [inv, con, nda, int, lnk].find((r) => r.error);
    if (failed?.error) {
      setError(failed.error.message);
      return;
    }
    const rows = (inv.data as Investor[]) ?? [];
    // RLS already limits a salesperson to their own; this also covers "view as".
    const visible = caps.seesAllInvestors ? rows : rows.filter((i) => i.sales_id === userId);
    setInvestors(visible);
    setContacts((con.data as InvestorContact[]) ?? []);
    setNdas((nda.data as Nda[]) ?? []);
    setInterests((int.data as InvestorInterest[]) ?? []);
    setLinks((lnk.data as InvestorLink[]) ?? []);
    setDeals(Object.fromEntries(((c.data as Deal[]) ?? []).map((x) => [x.id, x])));
    setDocs(((d.data as ClientDoc[]) ?? []).filter((x) => x.file_url || x.mirror_path));
  }, [caps.seesAllInvestors, userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
    loadSales().then(setSales);
  }, [load]);

  // Everything per investor, computed once.
  const rows = useMemo(() => {
    return (investors ?? []).map((inv) => {
      const cs = contacts.filter((c) => c.investor_id === inv.id);
      const myNdas = ndas.filter((n) => n.investor_id === inv.id);
      const myInterests = interests.filter((i) => i.investor_id === inv.id);
      const myLinks = links.filter((l) => l.investor_id === inv.id);
      const missing = missingNdaFields(investorToLpValues(inv, cs));
      const signed = myNdas.some((n) => n.status === "Signed");
      const readiness: Readiness = signed ? "signed" : missing.length === 0 ? "ready" : "missing";
      const dealIds = new Set([
        ...myNdas.map((n) => n.case_id),
        ...myInterests.map((i) => i.case_id),
      ]);
      return { inv, cs, myNdas, myInterests, myLinks, missing, readiness, link: linkState(myLinks), dealIds };
    });
  }, [investors, contacts, ndas, interests, links]);

  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!onlyMine || r.inv.sales_id === userId) &&
        (!deal || r.dealIds.has(deal)) &&
        (!q ||
          `${investorName(r.inv)} ${r.inv.email ?? ""} ${r.cs.map((c) => `${c.name} ${c.email ?? ""}`).join(" ")}`
            .toLowerCase()
            .includes(q))
    );
  }, [rows, onlyMine, userId, deal, query]);

  const shown = useMemo(
    () =>
      scoped.filter(
        (r) =>
          !filter ||
          (filter === "link" ? r.link === "sent" || r.link === "opened" : r.readiness === filter)
      ),
    [scoped, filter]
  );

  const chips: { key: Filter; label: string; n: number }[] = [
    { key: "", label: "All", n: scoped.length },
    { key: "missing", label: "Missing info", n: scoped.filter((r) => r.readiness === "missing").length },
    { key: "link", label: "Waiting for investor", n: scoped.filter((r) => r.link === "sent" || r.link === "opened").length },
    { key: "ready", label: "NDA ready", n: scoped.filter((r) => r.readiness === "ready").length },
    { key: "signed", label: "NDA signed", n: scoped.filter((r) => r.readiness === "signed").length },
  ];

  const open = rows.find((r) => r.inv.id === openId) ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{onlyMine ? "My investors" : "Investors"}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {investors === null
              ? "Loading…"
              : `${shown.length} ${shown.length === 1 ? "investor" : "investors"}${
                  deal && deals[deal] ? ` on ${deals[deal].name}` : ""
                }.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="rounded-full bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-700"
        >
          Add investor
        </button>
      </div>

      <CoverageCheck />

      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <button
            key={c.key || "all"}
            type="button"
            onClick={() => setFilter(filter === c.key ? "" : c.key)}
            aria-pressed={filter === c.key}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              filter === c.key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            {c.label} · {c.n}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input max-w-xs"
          type="search"
          placeholder="Search investor, contact, email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="input max-w-[14rem]" value={deal} onChange={(e) => setDeal(e.target.value)}>
          <option value="">All deals</option>
          {Object.values(deals).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        {caps.seesAllInvestors && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
            Only mine
          </label>
        )}
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {investors !== null && shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          {investors.length === 0
            ? "No investor yet. Use “Add investor” to create the first one."
            : "No investor matches these filters."}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {shown.map((r) => {
            const linkLabel = LINK_LABEL[r.link];
            const dealList = [...r.dealIds].map((id) => deals[id!]).filter(Boolean);
            return (
              <li key={r.inv.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(r.inv.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-600"
                    title={r.inv.counterparty_type === "company" ? "Company" : "Individual"}
                  >
                    {r.inv.counterparty_type === "company" ? "Co" : "In"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{investorName(r.inv)}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {[
                        r.inv.counterparty_type === "company"
                          ? `${r.cs.length} ${r.cs.length === 1 ? "contact" : "contacts"}`
                          : r.inv.email,
                        TIERS.find((t) => t.value === r.inv.tier)?.label.split(" · ")[0],
                        dealList.length ? dealList.map((d) => d.name).join(", ") : "No deal yet",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {dealList.length > 0 && (
                    <span className="hidden -space-x-2 sm:flex">
                      {dealList.slice(0, 4).map((d) => (
                        <CaseLogo
                          key={d.id}
                          project={d as Case}
                          className="h-7 w-7 shrink-0 rounded-lg ring-2 ring-white"
                          monogramClassName="text-xs"
                        />
                      ))}
                    </span>
                  )}
                  {linkLabel && (
                    <span className="hidden rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 md:block">
                      {linkLabel}
                    </span>
                  )}
                  <ReadinessBadge readiness={r.readiness} missing={r.missing.length} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={Boolean(open)} onClose={() => setOpenId(null)} title={open ? investorName(open.inv) : ""}>
        {open && (
          <InvestorSheet
            investor={open.inv}
            contacts={open.cs}
            ndas={open.myNdas}
            interests={open.myInterests}
            links={open.myLinks}
            missing={open.missing}
            deals={deals}
            docs={docs}
            sales={sales}
            canEdit={caps.canEditContent || (role === "sales" && open.inv.sales_id === userId)}
            canAssign={caps.canEditContent}
            onChanged={load}
          />
        )}
      </Sheet>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add an investor">
        {adding && (
          <AddInvestor
            isSales={role === "sales"}
            userId={userId}
            sales={sales}
            existing={investors ?? []}
            onDone={(id) => {
              setAdding(false);
              load().then(() => setOpenId(id));
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function AddInvestor({
  isSales,
  userId,
  sales,
  existing,
  onDone,
}: {
  isSales: boolean;
  userId: string | null;
  sales: TeamMember[];
  existing: Investor[];
  onDone: (id: string) => void;
}) {
  const [values, setValues] = useState<LpValues>(emptyLpValues);
  const [tier, setTier] = useState<Tier | "">("");
  const [salesId, setSalesId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name =
    values.counterpartyType === "individual"
      ? `${values.firstName} ${values.lastName}`.trim()
      : values.companyName.trim();
  const duplicate = name
    ? existing.find((i) => investorName(i).toLowerCase() === name.toLowerCase())
    : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = validateLp(values, false);
    if (problem) return setError(problem);
    if (tier === "") return setError("Pick a tier.");
    setSaving(true);
    setError(null);
    const res = await createInvestor(supabase, values, {
      tier,
      salesId: isSales ? userId : salesId || null,
    });
    setSaving(false);
    if ("error" in res) return setError(res.error);
    onDone(res.id);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <LpFields values={values} onChange={setValues} strict={false} />
      {duplicate && (
        <p className="rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          “{investorName(duplicate)}” is already in the list. Open it instead of adding it twice.
        </p>
      )}
      <LpSection title="Pipeline">
        <div className="grid gap-4 sm:grid-cols-2">
          <LpField label="Tier" required>
            <select
              className="input"
              value={tier}
              onChange={(e) => setTier(e.target.value ? (Number(e.target.value) as Tier) : "")}
            >
              <option value="">Select a tier…</option>
              {TIERS.map((t) => (
                <option key={t.value} value={t.value} title={t.description}>
                  {t.label}
                </option>
              ))}
            </select>
          </LpField>
          <LpField label="Sales">
            {isSales ? (
              <p className="py-2 text-sm text-slate-700">You</p>
            ) : (
              <select className="input" value={salesId} onChange={(e) => setSalesId(e.target.value)}>
                <option value="">Nobody yet</option>
                {sales.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
          </LpField>
        </div>
      </LpSection>
      {error && <p className="rounded-2xl bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-full bg-slate-900 px-6 py-3 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
      >
        {saving ? "Adding…" : "Add investor"}
      </button>
      <p className="text-xs text-slate-500">
        You can add contacts, send a link for the missing NDA details and set the interest per deal once it is created.
      </p>
    </form>
  );
}
