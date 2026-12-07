"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatDate } from "@/lib/utils";
import { Task, TASK_KIND_LABEL, currentUserId, isOverdue, loadTasks } from "@/lib/tasks";

interface DealRef {
  id: string;
  slug: string;
  name: string;
}

/**
 * "My tasks": the documents waiting for the signed-in person, grouped by deal.
 * Open questions and to-dos now live in each deal's Workspace.
 */
export default function TasksPage() {
  const [mine, setMine] = useState<Task[] | null>(null);
  const [deals, setDeals] = useState<Record<string, DealRef>>({});

  useEffect(() => {
    let live = true;
    (async () => {
      const id = await currentUserId();
      if (!id) return;
      const [tasks, cases] = await Promise.all([
        loadTasks(id),
        supabase.from("cases").select("id, slug, name"),
      ]);
      if (!live) return;
      setDeals(Object.fromEntries((cases.data ?? []).map((c) => [c.id, c as DealRef])));
      setMine(tasks);
    })();
    return () => {
      live = false;
    };
  }, []);

  if (!mine) return <p className="text-sm text-slate-500">Loading…</p>;

  const groups = groupByDeal(mine, deals);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">My tasks</h1>
        <p className="mt-1 text-sm text-slate-500">
          {mine.length === 0
            ? "No document is waiting for you."
            : `${mine.length} ${mine.length === 1 ? "document" : "documents"} to provide.`}{" "}
          Questions and to-dos are in each deal&apos;s Workspace.
        </p>
      </div>

      {groups.map((g) => (
        <section key={g.key}>
          <DealTitle deal={g.deal} count={g.tasks.length} />
          <ul className="space-y-2">
            {g.tasks.map((t) => (
              <TaskRow key={`${t.kind}-${t.id}`} task={t} slug={g.deal?.slug} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function groupByDeal(tasks: Task[], deals: Record<string, DealRef>) {
  const map = new Map<string, { key: string; deal: DealRef | null; tasks: Task[] }>();
  for (const t of tasks) {
    const key = t.case_id ?? "none";
    if (!map.has(key)) map.set(key, { key, deal: t.case_id ? (deals[t.case_id] ?? null) : null, tasks: [] });
    map.get(key)!.tasks.push(t);
  }
  return [...map.values()].sort((a, b) => (a.deal?.name ?? "~").localeCompare(b.deal?.name ?? "~"));
}

function DealTitle({ deal, count }: { deal: DealRef | null; count: number }) {
  return (
    <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
      {deal ? (
        <Link href={`/cases/${deal.slug}`} className="hover:underline">
          {deal.name}
        </Link>
      ) : (
        "No deal"
      )}
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
        {count}
      </span>
    </h2>
  );
}

function TaskRow({ task, slug }: { task: Task; slug?: string }) {
  const late = isOverdue(task.due_date);
  const body = (
    <>
      <span className="mt-0.5 shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
        {TASK_KIND_LABEL[task.kind]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-900">{task.title}</p>
        <p className="mt-0.5 text-xs text-slate-400">
          {task.due_date ? (
            <span className={late ? "font-medium text-red-600" : ""}>
              {late ? "Overdue · " : "Due "}
              {formatDate(task.due_date)}
            </span>
          ) : (
            "No due date"
          )}
        </p>
      </div>
    </>
  );
  const rowClass = "flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3";
  return (
    <li className="flex items-center rounded-2xl border border-slate-200 bg-white">
      {slug ? (
        <Link href={`/cases/${slug}`} className={`${rowClass} hover:bg-slate-50`}>
          {body}
        </Link>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
    </li>
  );
}
