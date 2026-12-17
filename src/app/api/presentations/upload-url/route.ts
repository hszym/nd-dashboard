import { NextRequest, NextResponse } from "next/server";
import { PRESENTATIONS_BUCKET, PRESENTATION_MAX_BYTES } from "@/lib/meetings";
import { requirePresentationEditor, storagePath } from "@/lib/presentation-server";

// Step 1 of publishing a deal's meeting.html: a one-time signed upload URL (the file can be
// a few MB, more than a request body allows). The caller PUTs the file to `signedUrl` with
// Content-Type text/html, then calls POST /api/presentations with the returned `path`.
// Works with an API token (Claude Code) or a signed-in editor session (the dashboard).

export async function POST(request: NextRequest) {
  const auth = await requirePresentationEditor(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => null);
  const slug = typeof body?.slug === "string" ? body.slug : "";
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return NextResponse.json({ error: "Expected { slug }." }, { status: 400 });
  const { data: deal } = await auth.admin.from("cases").select("id").eq("slug", slug).maybeSingle();
  if (!deal) return NextResponse.json({ error: "Unknown deal." }, { status: 404 });

  const { data, error } = await auth.admin.storage
    .from(PRESENTATIONS_BUCKET)
    .createSignedUploadUrl(storagePath(deal.id));
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Could not create the upload URL." }, { status: 500 });

  return NextResponse.json({
    path: data.path,
    signedUrl: data.signedUrl,
    maxBytes: PRESENTATION_MAX_BYTES,
    contentType: "text/html",
  });
}
