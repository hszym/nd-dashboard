import { NextRequest, NextResponse } from "next/server";
import { isValidRole, roleAtOrBelow } from "@/lib/auth";
import { requireCapability, type Caller } from "@/lib/auth-server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

async function countAdmins(adminClient: AdminClient) {
  const { count } = await adminClient
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin");
  return count ?? 0;
}

async function targetRole(adminClient: AdminClient, id: string): Promise<string | null> {
  const { data } = await adminClient.from("profiles").select("role").eq("id", id).maybeSingle();
  return (data?.role as string | undefined) ?? null;
}

/** Non-admins who manage users can't change or remove an admin account. */
function cannotTouch(caller: Caller, target: string | null): boolean {
  return target === "admin" && caller.role !== "admin";
}

function client(): AdminClient | NextResponse {
  try {
    return createSupabaseAdminClient();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Not configured" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireCapability("canManageUsers");
  if (!caller) {
    return NextResponse.json({ error: "Not allowed to manage users." }, { status: 403 });
  }
  const { id } = await params;
  const body = await request.json().catch(() => null);

  const adminClient = client();
  if (adminClient instanceof NextResponse) return adminClient;

  const current = await targetRole(adminClient, id);
  if (id !== caller.user.id && cannotTouch(caller, current)) {
    return NextResponse.json({ error: "Only an admin can change an admin account." }, { status: 403 });
  }

  // Changing the display name (allowed for oneself too).
  if (typeof body?.display_name === "string") {
    const name = body.display_name.trim();
    if (!name || name.length > 80) {
      return NextResponse.json({ error: "The name must be 1 to 80 characters." }, { status: 400 });
    }
    const { error } = await adminClient.from("profiles").update({ display_name: name }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  // Marking someone as able to sell (allowed for oneself too).
  if (typeof body?.can_sell === "boolean") {
    const { error } = await adminClient.from("profiles").update({ can_sell: body.can_sell }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const role = body?.role;
  if (!isValidRole(role)) {
    return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  }

  if (id === caller.user.id) {
    return NextResponse.json(
      { error: "You can't change your own role — ask an admin to." },
      { status: 400 }
    );
  }

  if (role === "admin" && caller.role !== "admin") {
    return NextResponse.json({ error: "Only an admin can make someone an admin." }, { status: 403 });
  }
  if (!roleAtOrBelow(caller.role, role)) {
    return NextResponse.json({ error: "You can't give a role above your own." }, { status: 403 });
  }

  // Don't allow demoting the last remaining admin.
  if (current === "admin" && role !== "admin" && (await countAdmins(adminClient)) <= 1) {
    return NextResponse.json({ error: "Can't remove the last admin." }, { status: 400 });
  }

  const { error } = await adminClient.from("profiles").update({ role }).eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireCapability("canManageUsers");
  if (!caller) {
    return NextResponse.json({ error: "Not allowed to manage users." }, { status: 403 });
  }
  const { id } = await params;

  if (id === caller.user.id) {
    return NextResponse.json(
      { error: "You can't delete your own account — ask an admin to." },
      { status: 400 }
    );
  }

  const adminClient = client();
  if (adminClient instanceof NextResponse) return adminClient;

  const current = await targetRole(adminClient, id);
  if (cannotTouch(caller, current)) {
    return NextResponse.json({ error: "Only an admin can remove an admin account." }, { status: 403 });
  }
  if (current === "admin" && (await countAdmins(adminClient)) <= 1) {
    return NextResponse.json({ error: "Can't remove the last admin." }, { status: 400 });
  }

  const { error } = await adminClient.auth.admin.deleteUser(id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
