"use server";

import { cookies } from "next/headers";
import { capabilities, getRole } from "@/lib/auth";
import { parseViewAs, VIEW_AS_COOKIE } from "@/lib/viewer-shared";
import { createSupabaseServerClient } from "@/lib/supabase-server";

/**
 * Starts ("nd", "support", "sales:<user id>") or ends (null) previewing the dashboard
 * as another role. Only for roles that may preview, and never above one's own role.
 */
export async function setViewAs(value: string | null): Promise<{ error?: string }> {
  const store = await cookies();
  if (!value) {
    store.delete(VIEW_AS_COOKIE);
    return {};
  }
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };
  const role = await getRole(supabase, user.id);
  if (!capabilities(role).canViewAs || !parseViewAs(value, role)) {
    return { error: "You can't view the dashboard as that role." };
  }
  store.set(VIEW_AS_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return {};
}
