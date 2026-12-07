"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase, Case, CaseRound, roundTotals } from "@/lib/supabase";
import { currentUserId, loadTaskCounts } from "@/lib/tasks";
import { useViewer } from "@/lib/viewer";
import { useIsDesktop } from "@/lib/useIsDesktop";
import { formatAmount, formatDate } from "@/lib/utils";
import AmbientBackground from "@/components/AmbientBackground";
import ProjectCarousel, { TaskBadge } from "@/components/ProjectCarousel";
import CaseLogo from "@/components/CaseLogo";
import StageBadge from "@/components/StageBadge";
import WorkspaceLink from "@/components/WorkspaceLink";

export default function HomePage() {
  const { caps, role } = useViewer();
  const isDesktop = useIsDesktop();
  const [cases, setCases] = useState<Case[] | null>(null);
  const [rounds, setRounds] = useState<CaseRound[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [taskCounts, setTaskCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!caps.seesTasks) return;
    let live = true;
    currentUserId().then((id) => {
      if (id)
        loadTaskCounts(id).then((c) => {
          if (live) setTaskCounts(c);
        });
    });
    return () => {
      live = false;
    };
  }, [caps.seesTasks]);

  useEffect(() => {
    let active = true;
    async function load() {
      const [{ data, error }, { data: roundRows }] = await Promise.all([
        supabase.from("cases").select("*").order("created_at", { ascending: false }),
        supabase.from("case_rounds").select("*").order("sort"),
      ]);
      if (!active) return;
      if (error) {
        setError(error.message);
        return;
      }
      setCases((data as Case[]) ?? []);
      setRounds((roundRows as CaseRound[]) ?? []);
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  // The "Add a new deal" slide sits past the last case: no case, default tint.
  const current = isDesktop ? undefined : cases?.[active];
  const colors = (current?.brand_colors ?? []).map((c) => c.hex);

  let content: React.ReactNode;
  if (error) {
    content = <Notice tone="error">Could not load cases: {error}</Notice>;
  } else if (!cases) {
    content = <p className="py-24 text-center text-sm text-slate-500">Loading…</p>;
  } else if (cases.length === 0 && !caps.canCreateDeals) {
    content = (
      <Notice>
        <h2 className="text-lg font-semibold text-slate-900">No deals yet</h2>
        <p className="mt-1 text-sm text-slate-500">Nothing to show here for now.</p>
      </Notice>
    );
  } else if (isDesktop) {
    content = (
      <DealGrid
        cases={cases}
        rounds={rounds}
        taskCounts={taskCounts}
        showMoney={caps.seesMoney}
        showAdd={caps.canCreateDeals}
      />
    );
  } else {
    content = (
      <div className="relative left-1/2 w-screen -translate-x-1/2">
        {role === "sales" && (
          <div className="flex justify-center">
            <Link
              href="/investors"
              className="glass rounded-full px-4 py-2 text-sm font-medium text-slate-800 hover:bg-white/80"
            >
              My investors →
            </Link>
          </div>
        )}
        <ProjectCarousel
          projects={cases}
          showAddCard={caps.canCreateDeals}
          active={active}
          onActiveChange={setActive}
          taskCounts={taskCounts}
        />
        {current && (
          <p className="mt-5 text-center text-sm text-slate-500">
            {[current.sector, current.sponsor && `Sponsor: ${current.sponsor}`]
              .filter(Boolean)
              .join(" · ") || " "}
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      <AmbientBackground colors={colors} />
      {content}
    </>
  );
}

/** Desktop home: every deal at a glance, one card each. */
function DealGrid({
  cases,
  rounds,
  taskCounts,
  showMoney,
  showAdd,
}: {
  cases: Case[];
  rounds: CaseRound[];
  taskCounts: Record<string, number>;
  showMoney: boolean;
  showAdd: boolean;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl px-8">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Deals</h1>
          <p className="mt-1 text-sm text-slate-500">
            {cases.length} {cases.length === 1 ? "deal" : "deals"}
          </p>
        </div>
        {showAdd && (
          <Link
            href="/cases/new"
            className="rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
          >
            + New deal
          </Link>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-5 xl:grid-cols-3">
        {cases.map((c) => {
          const dealRounds = rounds.filter((r) => r.case_id === c.id);
          const totals = roundTotals(dealRounds);
          const deadline =
            dealRounds
              .filter((r) => r.status === "raising" && r.deadline)
              .map((r) => r.deadline as string)
              .sort()[0] ?? null;
          return (
            <li key={c.id} className="relative">
              <Link
                href={`/cases/${c.slug}`}
                className="glass flex h-full flex-col gap-4 rounded-[1.75rem] p-5 shadow-[0_20px_50px_-25px_rgba(15,23,42,0.35)] transition-colors hover:bg-white/75"
              >
                <div className="flex items-center gap-4">
                  <CaseLogo project={c} className="h-16 w-16 shrink-0 rounded-2xl shadow-md" monogramClassName="text-2xl" />
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold tracking-tight text-slate-900">{c.name}</h2>
                    <p className="truncate text-sm text-slate-500">{c.sector ?? "—"}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <StageBadge stage={c.stage} />
                  <span className="rounded-full bg-white/60 px-2.5 py-1 text-slate-600">DD · {c.dd_stage}</span>
                </div>
                {showMoney && (
                  <div className="mt-auto space-y-2">
                    {totals.length === 0 && <p className="text-xs text-slate-400">No target set yet.</p>}
                    {totals.map((t) => (
                      <div key={t.currency}>
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="font-medium text-slate-900">{formatAmount(t.raised, t.currency)}</span>
                          <span className="text-xs text-slate-500">of {formatAmount(t.target, t.currency)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-900/10">
                          <div
                            className="h-full rounded-full bg-slate-900"
                            style={{ width: `${t.target > 0 ? Math.min((t.raised / t.target) * 100, 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {deadline && <p className="text-xs text-slate-500">Deadline {formatDate(deadline)}</p>}
                  </div>
                )}
              </Link>
              <TaskBadge mine={taskCounts[c.id] ?? 0} />
              {/* Outside the card's link: an anchor can't sit inside another. */}
              <div className="absolute right-4 top-4">
                <WorkspaceLink caseData={c} variant="icon" />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Notice({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "error";
}) {
  return (
    <div
      className={`mx-auto mt-16 max-w-md rounded-[2rem] border p-10 text-center backdrop-blur-2xl ${
        tone === "error"
          ? "border-transparent bg-red-500/10 text-sm text-red-700"
          : "border-transparent bg-white/50"
      }`}
    >
      {children}
    </div>
  );
}
