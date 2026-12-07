import { supabase } from "@/lib/supabase";

/** What a task is: an open question, a document to provide, or a tracker to-do. */
export type TaskKind = "question" | "document" | "todo";

/** One row of the `my_open_tasks` view (all open tasks; `assignee_id` null = nobody has it yet). */
export interface Task {
  kind: TaskKind;
  id: string;
  case_id: string | null;
  title: string;
  assignee_id: string | null;
  due_date: string | null;
  priority: string | null;
  created_at: string;
}

export interface TeamMember {
  id: string;
  name: string;
  /** Marked "can sell" in Users: shown as a column of the investors table. */
  canSell: boolean;
}

export const TASK_KIND_LABEL: Record<TaskKind, string> = {
  question: "Question",
  document: "Document",
  todo: "To-do",
};

/** The team directory, for choosing who a task goes to. */
export async function loadTeam(): Promise<TeamMember[]> {
  const { data } = await supabase
    .from("profiles")
    .select("id, display_name, can_sell")
    .order("display_name");
  return (data ?? []).map((p) => ({
    id: p.id as string,
    name: (p.display_name as string | null)?.trim() || "Unnamed",
    canSell: Boolean(p.can_sell),
  }));
}

/** The people who can sell: they are the columns of the investors table. */
export async function loadSales(): Promise<TeamMember[]> {
  return (await loadTeam()).filter((m) => m.canSell);
}

export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/**
 * The task kinds the dashboard still shows. Open questions and tracker to-dos now live in
 * each deal's Workspace; their rows are kept in the database but no longer listed here.
 */
const SHOWN_KINDS: TaskKind[] = ["document"];

/** The signed-in person's open tasks (documents to provide). */
export async function loadTasks(userId: string): Promise<Task[]> {
  const { data } = await supabase
    .from("my_open_tasks")
    .select("*")
    .eq("assignee_id", userId)
    .in("kind", SHOWN_KINDS)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(2000);
  return (data ?? []) as Task[];
}

/** The person's open tasks per deal (by case id). */
export async function loadTaskCounts(userId: string): Promise<Record<string, number>> {
  const { data } = await supabase
    .from("my_open_tasks")
    .select("case_id")
    .eq("assignee_id", userId)
    .in("kind", SHOWN_KINDS)
    .limit(5000);
  const mine: Record<string, number> = {};
  for (const r of data ?? []) {
    const id = r.case_id as string | null;
    if (id) mine[id] = (mine[id] ?? 0) + 1;
  }
  return mine;
}

/** Assigns a document through the database function (it only touches the assignment columns). */
export async function assignDocument(
  caseId: string,
  type: string,
  assignee: string | null,
  due: string | null = null,
  roundId: string | null = null
) {
  return supabase.rpc("assign_document", {
    p_case_id: caseId,
    p_type: type,
    p_assignee: assignee,
    p_due: due,
    p_round_id: roundId,
  });
}

export function isOverdue(due: string | null): boolean {
  return Boolean(due) && due! < new Date().toISOString().slice(0, 10);
}
