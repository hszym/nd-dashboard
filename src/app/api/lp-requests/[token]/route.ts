import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { lpValuesToRow, sanitizeLpValues, validateLp } from "@/lib/lp";
import { Investor, InvestorContact, investorToLpValues, saveInvestorValues } from "@/lib/investors";

// Public endpoints (no login): the only thing that makes them safe is that the
// token is an unguessable secret, so they return as little as possible and never
// touch anything except the investor the token names. A link works until it
// expires (one week), is revoked, or the investor has a signed NDA.

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const UNAVAILABLE = "This link is no longer available. Please ask for a new one.";

type RequestState = "open" | "locked" | "expired" | "revoked" | "invalid";

interface LinkRow {
  id: string;
  case_id: string | null;
  investor_id: string | null;
  status: "pending" | "submitted" | "revoked";
  expires_at: string;
  opened_at: string | null;
  cases: { name: string } | { name: string }[] | null;
}

function adminOrNull() {
  try {
    return createSupabaseAdminClient();
  } catch {
    return null;
  }
}

type Admin = NonNullable<ReturnType<typeof adminOrNull>>;

async function loadLink(admin: Admin, token: string): Promise<{ link: LinkRow | null; state: RequestState }> {
  const { data } = await admin
    .from("lp_requests")
    .select("id, case_id, investor_id, status, expires_at, opened_at, cases(name)")
    .eq("token", token)
    .maybeSingle();
  const link = data as LinkRow | null;
  if (!link) return { link: null, state: "invalid" };
  if (link.status === "revoked") return { link, state: "revoked" };
  if (new Date(link.expires_at).getTime() <= Date.now()) return { link, state: "expired" };
  if (link.investor_id) {
    const { data: signed } = await admin
      .from("ndas")
      .select("id")
      .eq("investor_id", link.investor_id)
      .eq("status", "Signed")
      .limit(1);
    if (signed && signed.length > 0) return { link, state: "locked" };
  } else if (link.status === "submitted") {
    return { link, state: "locked" };
  }
  return { link, state: "open" };
}

/** Link status plus (only when open) the deal name and what we already know about the investor. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) {
    return NextResponse.json({ state: "invalid" satisfies RequestState });
  }
  const admin = adminOrNull();
  if (!admin) {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }

  const { link, state } = await loadLink(admin, token);
  if (!link || state !== "open") return NextResponse.json({ state });

  if (!link.opened_at) {
    await admin.from("lp_requests").update({ opened_at: new Date().toISOString() }).eq("id", link.id);
  }

  let values = null;
  if (link.investor_id) {
    const [inv, contacts] = await Promise.all([
      admin.from("investors").select("*").eq("id", link.investor_id).maybeSingle(),
      admin.from("investor_contacts").select("*").eq("investor_id", link.investor_id),
    ]);
    if (inv.data) {
      values = investorToLpValues(inv.data as Investor, (contacts.data as InvestorContact[]) ?? []);
    }
  }

  const relation = link.cases;
  const dealName = Array.isArray(relation) ? relation[0]?.name : relation?.name;
  return NextResponse.json({ state, dealName: dealName ?? null, values });
}

/** Saves the investor's details. Can be repeated until the link expires or the NDA is signed. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) {
    return NextResponse.json({ error: UNAVAILABLE }, { status: 404 });
  }

  const body = await request.json().catch(() => null);

  // Honeypot: real people never fill the hidden field; pretend success to bots.
  if (typeof body?.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ ok: true });
  }

  const values = sanitizeLpValues(body?.values);
  const problem = validateLp(values, true);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
  }

  const admin = adminOrNull();
  if (!admin) {
    return NextResponse.json(
      { error: "This form is temporarily unavailable. Please try again later." },
      { status: 503 }
    );
  }

  const { link, state } = await loadLink(admin, token);
  if (!link || state !== "open") {
    return NextResponse.json({ error: UNAVAILABLE }, { status: 409 });
  }

  const now = new Date().toISOString();
  const fail = NextResponse.json(
    { error: "Something went wrong saving your details. Please try again." },
    { status: 500 }
  );

  if (link.investor_id) {
    const err = await saveInvestorValues(admin, link.investor_id, values);
    if (err) return fail;

    // A link made from a deal also puts the investor on that deal.
    if (link.case_id) {
      const { data: existing } = await admin
        .from("ndas")
        .select("id")
        .eq("investor_id", link.investor_id)
        .eq("case_id", link.case_id)
        .limit(1);
      if (!existing || existing.length === 0) {
        const { error: insertError } = await admin.from("ndas").insert({
          case_id: link.case_id,
          investor_id: link.investor_id,
          ...lpValuesToRow(values),
          lp_status: "Contacted",
          status: "Draft",
        });
        if (insertError) return fail;
      }
    }
    await admin
      .from("lp_requests")
      .update({ status: "submitted", submitted_at: now, data: values })
      .eq("id", link.id);
    return NextResponse.json({ ok: true });
  }

  // A blank link made from a deal: the first submission creates the investor (through the
  // NDA row) and ties the link to it, so it can be reopened and corrected until signed.
  const { data: claimed } = await admin
    .from("lp_requests")
    .update({ status: "submitted", submitted_at: now, data: values })
    .eq("id", link.id)
    .eq("status", "pending")
    .is("investor_id", null)
    .select("id, case_id")
    .maybeSingle();
  if (!claimed) {
    return NextResponse.json({ error: UNAVAILABLE }, { status: 409 });
  }

  const { data: inserted, error: insertError } = await admin
    .from("ndas")
    .insert({
      case_id: claimed.case_id,
      ...lpValuesToRow(values),
      lp_status: "Contacted",
      status: "Draft",
    })
    .select("id, investor_id")
    .single();

  if (insertError || !inserted) {
    // Give the link back so the LP can try again.
    await admin
      .from("lp_requests")
      .update({ status: "pending", submitted_at: null, data: null })
      .eq("id", claimed.id);
    return fail;
  }

  await admin
    .from("lp_requests")
    .update({ nda_id: inserted.id, investor_id: inserted.investor_id })
    .eq("id", claimed.id);

  return NextResponse.json({ ok: true });
}
