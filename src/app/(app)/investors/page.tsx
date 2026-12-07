"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  supabase,
  Case,
  CaseDocument,
  LpStatus,
  LP_STATUSES,
  Nda,
  Tier,
  TIERS,
  ndaCounterpartyName,
  tierInfo,
} from "@/lib/supabase";
import { useViewer } from "@/lib/viewer";
import { ndaMailtoLink } from "@/lib/nda-email";
import CaseLogo from "@/components/CaseLogo";
import CoverageCheck from "@/components/CoverageCheck";
import LpStatusBadge from "@/components/LpStatusBadge";
import NdaStatusBadge from "@/components/NdaStatusBadge";
import Sheet from "@/components/Sheet";

type Deal = Pick<Case, "id" | "slug" | "name" | "logo_url" | "brand_colors" | "stage">;
type ClientDoc = Pick<CaseDocument, "id" | "case_id" | "type" | "file_url" | "mirror_path">;

/**
 * "My investors": a light CRM for a salesperson. Their investors across every deal, the
 * deal's client documents to send, and a check that an investor isn't already covered.
 * Editors and ND see everyone's (with a "Mine" filter).
 */
export default function InvestorsPage() {
  const { caps, role, userId } = useViewer();
  const [lps, setLps] = useState<Nda[] | null>(null);
  const [deals, setDeals] = useState<Record<string, Deal>>({});
  const [docs, setDocs] = useState<ClientDoc[]>([]);
  const [query, setQuery] = useState("");
  const [deal, setDeal] = useState("");
  const [status, setStatus] = useState<LpStatus | "">("");
  const [onlyMine, setOnlyMine] = useState(role === "sales");
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [n, c, d] = await Promise.all([
      supabase.from("ndas").select("*").order("updated_at", { ascending: false }),
      supabase.from("cases").select("id, slug, name, logo_url, brand_colors, stage").order("name"),
      // Client documents only: never the internal Case Review.
      supabase
        .from("documents")
        .select("id, case_id, type, file_url, mirror_path")
        .neq("type", "Case Review"),
    ]);
    if (n.error) {
      setError(n.error.message);
      return;
    }
    const rows = (n.data as Nda[]) ?? [];
    // RLS already limits a salesperson to their own; this also covers "view as".
    setLps(caps.seesAllInvestors ? rows : rows.filter((l) => l.sales_id === userId));
    setDeals(Object.fromEntries(((c.data as Deal[]) ?? []).map((x) => [x.id, x])));
    setDocs(((d.data as ClientDoc[]) ?? []).filter((x) => x.file_url || x.mirror_path));
  }, [caps.seesAllInvestors, userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (lps ?? []).filter(
      (l) =>
        (!onlyMine || l.sales_id === userId) &&
        (!deal || l.case_id === deal) &&
        (!status || l.lp_status === status) &&
        (!q ||
          `${ndaCounterpartyName(l)} ${l.email ?? ""} ${l.representative_name ?? ""}`.toLowerCase().includes(q))
    );
  }, [lps, onlyMine, userId, deal, status, query]);

  const canEdit = (lp: Nda) => caps.canEditContent || (role === "sales" && lp.sales_id === userId);

  async function update(lp: Nda, patch: Partial<Nda>) {
    setError(null);
    setLps((prev) => (prev ? prev.map((l) => (l.id === lp.id ? { ...l, ...patch } : l)) : prev));
    const { error: err } = await supabase.from("ndas").update(patch).eq("id", lp.id);
    if (err) {
      setError(err.message);
      load();
    }
  }

  const open = lps?.find((l) => l.id === openId) ?? null;
  const openDeal = open ? deals[open.case_id] : null;
  const counts = LP_STATUSES.map((s) => ({ s, n: shown.filter((l) => l.lp_status === s).length }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{onlyMine ? "My investors" : "Investors"}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {lps === null
            ? "Loading…"
            : `${shown.length} ${shown.length === 1 ? "investor" : "investors"} across ${
                new Set(shown.map((l) => l.case_id)).size
              } deals.`}
        </p>
      </div>

      <CoverageCheck />

      <div className="flex flex-wrap gap-2">
        {counts.map(({ s, n }) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(status === s ? "" : s)}
            aria-pressed={status === s}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              status === s ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            {s} · {n}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input max-w-xs"
          type="search"
          placeholder="Search name, email, contact"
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

      {lps !== null && shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          {lps.length === 0
            ? "No investor is assigned to you yet. Add one from a deal's Investors page."
            : "No investor matches these filters."}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {shown.map((lp) => {
            const d = deals[lp.case_id];
            return (
              <li key={lp.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(lp.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                >
                  {d && <CaseLogo project={d as Case} className="h-9 w-9 shrink-0 rounded-xl" monogramClassName="text-sm" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{ndaCounterpartyName(lp)}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {[d?.name, lp.email, tierInfo(lp.tier)?.label].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="hidden sm:block">
                    <NdaStatusBadge status={lp.status} />
                  </span>
                  <LpStatusBadge status={lp.lp_status} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={Boolean(open)} onClose={() => setOpenId(null)} title={open ? ndaCounterpartyName(open) : ""}>
        {open && (
          <div className="space-y-5 text-sm">
            <dl className="space-y-2">
              <Row label="Deal">
                {openDeal ? (
                  <Link href={`/cases/${openDeal.slug}?tab=track`} className="font-medium text-slate-900 underline">
                    {openDeal.name}
                  </Link>
                ) : (
                  "—"
                )}
              </Row>
              <Row label="Type">{open.counterparty_type === "company" ? "Company" : "Individual"}</Row>
              {open.representative_name && (
                <Row label="Contact">
                  {open.representative_name}
                  {open.representative_position ? `, ${open.representative_position}` : ""}
                </Row>
              )}
              <Row label="Email">
                {open.email ? (
                  <a href={`mailto:${open.email}`} className="text-blue-600 underline">
                    {open.email}
                  </a>
                ) : (
                  "—"
                )}
              </Row>
              {open.place_address && <Row label="Address">{open.place_address}</Row>}
              <Row label="NDA">
                <NdaStatusBadge status={open.status} />
              </Row>
            </dl>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">Status</span>
                <select
                  className="input"
                  value={open.lp_status}
                  disabled={!canEdit(open)}
                  onChange={(e) => update(open, { lp_status: e.target.value as LpStatus })}
                >
                  {LP_STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">Tier</span>
                <select
                  className="input"
                  value={open.tier ?? ""}
                  disabled={!canEdit(open)}
                  onChange={(e) => update(open, { tier: e.target.value ? (Number(e.target.value) as Tier) : null })}
                >
                  <option value="">Not set</option>
                  {TIERS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={`/api/ndas/generate?id=${open.id}&format=pdf`}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                NDA PDF
              </a>
              {openDeal && (
                <a
                  href={ndaMailtoLink(open, openDeal.name)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Draft NDA email
                </a>
              )}
              {openDeal && (
                <Link
                  href={`/cases/${openDeal.slug}`}
                  className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700"
                >
                  Open deal (send NDA, intro email)
                </Link>
              )}
            </div>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Client documents</h3>
              {docs.filter((d) => d.case_id === open.case_id).length === 0 ? (
                <p className="text-slate-500">No client document available for this deal yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {docs
                    .filter((d) => d.case_id === open.case_id)
                    .map((d) => (
                      <li key={d.id}>
                        <a
                          href={d.mirror_path ? `/api/documents/${d.id}/open` : d.file_url!}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50"
                        >
                          <span className="font-medium text-slate-900">{d.type}</span>
                          <span className="text-xs text-slate-500">Open ↗</span>
                        </a>
                      </li>
                    ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-900">{children}</dd>
    </div>
  );
}
