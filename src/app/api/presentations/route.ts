import { NextRequest, NextResponse } from "next/server";
import { PRESENTATIONS_BUCKET } from "@/lib/meetings";
import {
  checkSize,
  isValidStoragePath,
  parseMeta,
  requirePresentationEditor,
  scanPresentation,
} from "@/lib/presentation-server";

// Step 2: registers an uploaded meeting.html as the deal's presentation. The server reads the
// file, takes the deal's pitch and approval from its `meeting-meta` header, scans it against
// the brief's rules (warnings only) and replaces the previous file.

export async function POST(request: NextRequest) {
  const auth = await requirePresentationEditor(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { admin, userId } = auth;

  const body = await request.json().catch(() => null);
  const slug = typeof body?.slug === "string" ? body.slug : "";
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return NextResponse.json({ error: "Expected { slug, path }." }, { status: 400 });
  const { data: deal } = await admin.from("cases").select("id, name").eq("slug", slug).maybeSingle();
  if (!deal) return NextResponse.json({ error: "Unknown deal." }, { status: 404 });
  if (!isValidStoragePath(deal.id, body?.path)) return NextResponse.json({ error: "Invalid path." }, { status: 400 });
  const path = body.path as string;

  const { data: file, error: dlErr } = await admin.storage.from(PRESENTATIONS_BUCKET).download(path);
  if (dlErr || !file) return NextResponse.json({ error: "The file was not found in storage. Upload it first." }, { status: 400 });
  const tooBig = checkSize(file.size);
  if (tooBig) {
    await admin.storage.from(PRESENTATIONS_BUCKET).remove([path]);
    return NextResponse.json({ error: tooBig }, { status: 400 });
  }
  const html = await file.text();
  const { meta, error: metaErr } = parseMeta(html);
  if (!meta) {
    await admin.storage.from(PRESENTATIONS_BUCKET).remove([path]);
    return NextResponse.json({ error: metaErr }, { status: 400 });
  }

  const warnings = scanPresentation(html);
  if (meta.deal.toLowerCase() !== deal.name.toLowerCase()) {
    warnings.push(`The header names "${meta.deal}" but this deal is "${deal.name}"`);
  }
  let status = meta.status;
  if (status === "approved" && (!meta.approved_by || !meta.approved_on)) {
    status = "draft";
    warnings.push("Marked approved without approved_by and approved_on: kept as draft");
  }

  const { data: previous } = await admin
    .from("case_presentations")
    .select("html_path, version")
    .eq("case_id", deal.id)
    .maybeSingle();
  const version = meta.version ?? (previous ? previous.version + 1 : 1);

  const { error } = await admin.from("case_presentations").upsert({
    case_id: deal.id,
    title: meta.deal,
    pitch: meta.pitch,
    status,
    approved_by: status === "approved" ? meta.approved_by : null,
    approved_on: status === "approved" ? meta.approved_on : null,
    version,
    html_path: path,
    size_bytes: file.size,
    warnings,
    updated_by: userId,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (previous?.html_path && previous.html_path !== path) {
    await admin.storage.from(PRESENTATIONS_BUCKET).remove([previous.html_path]);
  }
  return NextResponse.json({ ok: true, status, version, warnings });
}
