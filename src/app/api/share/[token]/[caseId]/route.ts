import { NextRequest, NextResponse } from "next/server";
import { readShareToken, sharedDeals } from "@/lib/share-link";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { PRESENTATIONS_BUCKET } from "@/lib/meetings";

// Public: one presentation behind a share link. The signed token is the credential.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string; caseId: string }> }) {
  const { token, caseId } = await params;
  const gone = () => NextResponse.json({ error: "This link has expired." }, { status: 404 });

  const share = readShareToken(token);
  if (!share || !share.c.includes(caseId)) return gone();
  const [deal] = await sharedDeals([caseId]);
  if (!deal) return gone();

  const { data: file, error } = await createSupabaseAdminClient().storage.from(PRESENTATIONS_BUCKET).download(deal.path);
  if (error || !file) return NextResponse.json({ error: "Could not read the presentation." }, { status: 500 });

  // The header names who approved the file: internal, so it stays here.
  const html = (await file.text()).replace(
    /<script[^>]*\bid=["']meeting-meta["'][^>]*>[\s\S]*?<\/script>/gi,
    ""
  );
  return NextResponse.json({ html }, { headers: { "Cache-Control": "no-store" } });
}
