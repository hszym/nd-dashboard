import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { PRESENTATIONS_BUCKET } from "@/lib/meetings";

// A deal's presentation (the HTML text) for the meeting view. The row is read as the caller
// (RLS), so a salesperson only gets approved ones; the private file is then read with the
// server's own access.

export async function GET(_request: NextRequest, { params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(caseId)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const supabase = await createSupabaseServerClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { data: row } = await supabase
    .from("case_presentations")
    .select("html_path, version")
    .eq("case_id", caseId)
    .maybeSingle();
  if (!row) return NextResponse.json({ error: "No presentation for this deal." }, { status: 404 });

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Not configured on the server." }, { status: 503 });
  }
  const { data: file, error } = await admin.storage.from(PRESENTATIONS_BUCKET).download(row.html_path);
  if (error || !file) return NextResponse.json({ error: "Could not read the presentation." }, { status: 500 });

  return NextResponse.json(
    { version: row.version, html: await file.text() },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
