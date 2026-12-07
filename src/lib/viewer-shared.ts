import { Role, isValidRole, roleAtOrBelow } from "@/lib/auth";

/** Cookie holding the "view as" choice: "nd", "support", or "sales:<user id>". */
export const VIEW_AS_COOKIE = "view_as";

export interface Viewer {
  /** The signed-in person's own role (what RLS enforces). */
  realRole: Role;
  realUserId: string;
  /** The role the UI renders for (differs while viewing as someone else). */
  role: Role;
  /** Whose data "mine" means: the previewed salesperson, else the signed-in person. */
  userId: string;
  viewingAs: boolean;
}

/** Reads the cookie value; null when absent, malformed, or above the real role. */
export function parseViewAs(
  value: string | undefined,
  realRole: Role
): { role: Role; userId: string | null } | null {
  if (!value) return null;
  const [role, userId] = value.split(":");
  if (!isValidRole(role) || role === realRole || !roleAtOrBelow(realRole, role)) return null;
  if (userId !== undefined && !/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return { role, userId: userId ?? null };
}
