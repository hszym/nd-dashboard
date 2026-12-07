import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { Capabilities, Role, capabilities, getRole } from "@/lib/auth";
import { parseViewAs, VIEW_AS_COOKIE, type Viewer } from "@/lib/viewer-shared";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export interface Caller {
  supabase: SupabaseClient;
  user: User;
  role: Role;
}

/**
 * For Route Handlers: builds a request-scoped session client, resolves the signed-in
 * user + their real role, and returns them if that role has the capability — or null,
 * so the route can bail out with a 401/403 in one line. "View as" never applies here.
 * Server-only (pulls in next/headers) — keep this out of @/lib/auth.
 */
export async function requireCapability(cap: keyof Capabilities): Promise<Caller | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const role = await getRole(supabase, user.id);
  if (!capabilities(role)[cap]) return null;
  return { supabase, user, role };
}

/** Only the admin role (creating or deleting deals). */
export function requireAdmin(): Promise<Caller | null> {
  return requireCapability("canCreateDeals");
}

/**
 * Who is looking at the page: their real role, and the role the UI renders for
 * ("view as" cookie, honoured only for roles that may preview and never upwards).
 */
export async function getViewer(): Promise<Viewer | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const realRole = await getRole(supabase, user.id);
  const store = await cookies();
  const viewAs = capabilities(realRole).canViewAs
    ? parseViewAs(store.get(VIEW_AS_COOKIE)?.value, realRole)
    : null;
  return {
    realRole,
    realUserId: user.id,
    role: viewAs?.role ?? realRole,
    userId: viewAs?.userId ?? user.id,
    viewingAs: Boolean(viewAs),
  };
}
