import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Who someone is in the dashboard (public.profiles.role). The database enforces the
 * same split through RLS (app_role(), can_edit_content(), is_sales()).
 */
export type Role = "admin" | "management" | "support" | "nd" | "sales";

/** Most access first: "view as" only goes to a role at or below one's own. */
export const ROLES: { value: Role; label: string; description: string }[] = [
  { value: "admin", label: "Admin", description: "Everything, including creating and deleting deals" },
  { value: "management", label: "Management", description: "Edits all content and manages users" },
  { value: "support", label: "Support", description: "Edits all content and manages users" },
  { value: "nd", label: "ND", description: "Sees where every deal stands and its documents" },
  { value: "sales", label: "Sales", description: "High-level deals, client documents and their own investors" },
];

export function roleLabel(role: Role | null | undefined): string {
  return ROLES.find((r) => r.value === role)?.label ?? "";
}

export function isValidRole(value: unknown): value is Role {
  return typeof value === "string" && ROLES.some((r) => r.value === value);
}

const RANK: Record<Role, number> = { admin: 4, management: 3, support: 3, nd: 2, sales: 1 };

/** True when `actor` may act as or hand out `target` (never above their own level). */
export function roleAtOrBelow(actor: Role, target: Role): boolean {
  return RANK[target] <= RANK[actor];
}

export interface Capabilities {
  /** Edit deals, documents, investors, rounds, brand kit; review the inbox. */
  canEditContent: boolean;
  /** Create or delete a deal. */
  canCreateDeals: boolean;
  /** Users page (non-admins can't create, promote or edit admins). */
  canManageUsers: boolean;
  /** Preview the dashboard as another role. */
  canViewAs: boolean;
  /** Target, raised, remaining, deadline. */
  seesMoney: boolean;
  /** The deal's internal Workspace link. */
  seesWorkspace: boolean;
  /** Items dropped for review. */
  seesInbox: boolean;
  /** Every investor, not only one's own. */
  seesAllInvestors: boolean;
  /** Internal documents (Case Review). */
  seesInternalDocs: boolean;
  /** "My tasks" (documents to provide). */
  seesTasks: boolean;
}

export function capabilities(role: Role): Capabilities {
  const editor = role === "admin" || role === "management" || role === "support";
  const notSales = role !== "sales";
  return {
    canEditContent: editor,
    canCreateDeals: role === "admin",
    canManageUsers: editor,
    canViewAs: editor,
    seesMoney: notSales,
    seesWorkspace: notSales,
    seesInbox: editor,
    seesAllInvestors: notSales,
    seesInternalDocs: notSales,
    seesTasks: notSales,
  };
}

export interface AdminUserRow {
  id: string;
  email: string | null;
  /** Name shown when a task is assigned (profiles.display_name). */
  display_name: string | null;
  /** Can be put in charge of investors (one column of the investors table). */
  can_sell: boolean;
  role: Role;
  created_at: string;
}

/**
 * Looks up the signed-in user's role from public.profiles. Falls back to the
 * least-privileged role ("sales") if there's no user or no profile row yet.
 */
export async function getRole(
  supabase: SupabaseClient,
  userId: string | undefined | null
): Promise<Role> {
  if (!userId) return "sales";
  const { data } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  return isValidRole(data?.role) ? data.role : "sales";
}
