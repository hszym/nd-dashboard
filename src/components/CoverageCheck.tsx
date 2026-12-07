"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

interface Match {
  investor: string;
  deal: string;
  deal_slug: string;
  covered_by: string | null;
}

/**
 * "Is this investor already covered?" Looks for similar names across every deal (also the
 * ones the person can't otherwise see) and shows only the name, the deal and who covers it.
 */
export function useCoverage(query: string): { matches: Match[]; loading: boolean } {
  const [result, setResult] = useState<{ q: string; matches: Match[] }>({ q: "", matches: [] });
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const t = window.setTimeout(async () => {
      const { data } = await supabase.rpc("find_investor_coverage", { q });
      if (live) setResult({ q, matches: (data as Match[] | null) ?? [] });
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  if (q.length < 2) return { matches: [], loading: false };
  return { matches: result.q === q ? result.matches : [], loading: result.q !== q };
}

/** The list of matches; `compact` for inline use under a form field. */
export function CoverageResults({
  query,
  compact = false,
  currentDealSlug,
}: {
  query: string;
  compact?: boolean;
  /** Highlights matches on the deal being worked on (a likely duplicate). */
  currentDealSlug?: string;
}) {
  const { matches, loading } = useCoverage(query);
  if (query.trim().length < 2) return null;
  if (loading && matches.length === 0) {
    return <p className="text-xs text-slate-400">Checking…</p>;
  }
  if (matches.length === 0) {
    return (
      <p className={`text-xs ${compact ? "text-slate-400" : "text-emerald-700"}`}>
        No investor with a similar name on any deal.
      </p>
    );
  }
  return (
    <div className={`rounded-xl border border-amber-200 bg-amber-50 ${compact ? "p-2.5" : "p-3"}`}>
      <p className="text-xs font-medium text-amber-900">
        Already on {matches.length === 1 ? "a deal" : "deals"} with a similar name:
      </p>
      <ul className="mt-1.5 space-y-1">
        {matches.map((m, i) => (
          <li key={`${m.deal_slug}-${m.investor}-${i}`} className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-amber-900">
            <span className="font-semibold">{m.investor}</span>
            <span className="text-amber-700">
              on {m.deal}
              {m.deal_slug === currentDealSlug && " (this deal)"} ·{" "}
              {m.covered_by ? `covered by ${m.covered_by}` : "nobody in charge yet"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Stand-alone search box (top of "My investors"). */
export default function CoverageCheck() {
  const [query, setQuery] = useState("");
  return (
    <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-900">Already covered?</span>
        <span className="mb-2 block text-xs text-slate-500">
          Type an investor or company name to see whether someone already covers them, on any deal.
        </span>
        <input
          className="input"
          type="search"
          placeholder="e.g. Rothschild, Anna Müller…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <CoverageResults query={query} />
    </div>
  );
}
