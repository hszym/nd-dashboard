import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createShare, SHARE_HOURS } from "@/lib/share-link";

const UUID = /^[0-9a-f-]{36}$/i;

// Creates a public link to some of a meeting's presentations. Signed-in people only; the meeting
// and the presentations are read as the caller (RLS), and only approved ones are shared.
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { meetingId?: unknown; caseIds?: unknown } | null;
  const meetingId = typeof body?.meetingId === "string" && UUID.test(body.meetingId) ? body.meetingId : null;
  const asked = Array.isArray(body?.caseIds)
    ? body.caseIds.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 20)
    : [];
  if (!meetingId || asked.length === 0) return NextResponse.json({ error: "Nothing to share." }, { status: 400 });

  const [meeting, presentations] = await Promise.all([
    supabase.from("meetings").select("prospect_name").eq("id", meetingId).maybeSingle(),
    supabase.from("case_presentations").select("case_id").eq("status", "approved").in("case_id", asked),
  ]);
  if (!meeting.data) return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  const approved = asked.filter((id) => presentations.data?.some((p) => p.case_id === id));
  if (approved.length === 0) {
    return NextResponse.json({ error: "None of these deals has an approved presentation." }, { status: 400 });
  }

  const expires = Math.floor(Date.now() / 1000) + SHARE_HOURS * 3600;
  let code: string;
  try {
    code = await createShare({ c: approved, n: meeting.data.prospect_name as string, e: expires }, user.user.id);
  } catch {
    return NextResponse.json({ error: "Could not create the link." }, { status: 503 });
  }
  return NextResponse.json({
    url: `${request.nextUrl.origin}/s/${code}`,
    expiresAt: new Date(expires * 1000).toISOString(),
    count: approved.length,
    skipped: asked.length - approved.length,
  });
}
