import type { SupabaseClient } from "@supabase/supabase-js";
import type { NdaCounterpartyType, Tier } from "@/lib/supabase";
import { emptyLpValues, LpValues, lpValuesToRow } from "@/lib/lp";

/** An investor: a company or an individual (table `investors`). */
export interface Investor {
  id: string;
  counterparty_type: NdaCounterpartyType;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  legal_form: string | null;
  jurisdiction: string | null;
  place_address: string | null;
  registration_agency: string | null;
  registration_number: string | null;
  tax_id: string | null;
  email: string | null;
  tier: Tier | null;
  sales_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** A person under an investor (table `investor_contacts`). */
export interface InvestorContact {
  id: string;
  investor_id: string;
  name: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  is_signatory: boolean;
  created_at: string;
}

/** "Never discussed" is the absence of a row. */
export type InterestLevel = "discussed" | "interested" | "maybe" | "not_interested";
export const INTEREST_OPTIONS: { value: InterestLevel | ""; label: string; tone: string }[] = [
  { value: "", label: "Never discussed", tone: "bg-slate-100 text-slate-500" },
  { value: "discussed", label: "Discussed", tone: "bg-sky-100 text-sky-700" },
  { value: "interested", label: "Interested", tone: "bg-emerald-100 text-emerald-700" },
  { value: "maybe", label: "Maybe", tone: "bg-amber-100 text-amber-700" },
  { value: "not_interested", label: "No interest", tone: "bg-rose-100 text-rose-700" },
];

export function interestOption(level: InterestLevel | null | undefined) {
  return INTEREST_OPTIONS.find((o) => o.value === (level ?? "")) ?? INTEREST_OPTIONS[0];
}

export interface InvestorInterest {
  investor_id: string;
  case_id: string;
  level: InterestLevel;
  note: string | null;
  source: "manual" | "meeting";
  meeting_id: string | null;
  updated_at: string;
}

/** A private link an investor opens to complete their own details (table `lp_requests`). */
export interface InvestorLink {
  id: string;
  investor_id: string | null;
  case_id: string | null;
  token: string;
  status: "pending" | "submitted" | "revoked";
  created_at: string;
  expires_at: string;
  opened_at: string | null;
  submitted_at: string | null;
}

export type LinkState = "none" | "sent" | "opened" | "submitted" | "expired";

/** Where the latest link stands. */
export function linkState(links: InvestorLink[]): LinkState {
  const live = links
    .filter((l) => l.status !== "revoked")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!live) return "none";
  if (live.submitted_at) return "submitted";
  if (new Date(live.expires_at).getTime() <= Date.now()) return "expired";
  return live.opened_at ? "opened" : "sent";
}

/** The newest link that still works (not revoked, not expired). */
export function activeLink(links: InvestorLink[]): InvestorLink | undefined {
  const now = Date.now();
  return links
    .filter((l) => l.status !== "revoked" && new Date(l.expires_at).getTime() > now)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

export function investorName(inv: Pick<Investor, "counterparty_type" | "first_name" | "last_name" | "company_name">): string {
  if (inv.counterparty_type === "individual") {
    return [inv.first_name, inv.last_name].filter(Boolean).join(" ") || "—";
  }
  return inv.company_name || "—";
}

const bySignatoryOrder = (a: InvestorContact, b: InvestorContact) => a.created_at.localeCompare(b.created_at);

/** The flat form shape the NDA works with: the investor plus its first two signatories. */
export function investorToLpValues(inv: Investor, contacts: InvestorContact[]): LpValues {
  const sig = contacts.filter((c) => c.is_signatory).sort(bySignatoryOrder);
  return {
    ...emptyLpValues,
    counterpartyType: inv.counterparty_type,
    firstName: inv.first_name ?? "",
    lastName: inv.last_name ?? "",
    companyName: inv.company_name ?? "",
    legalForm: inv.legal_form ?? "",
    jurisdiction: inv.jurisdiction ?? "",
    placeAddress: inv.place_address ?? "",
    registrationAgency: inv.registration_agency ?? "",
    registrationNumber: inv.registration_number ?? "",
    taxId: inv.tax_id ?? "",
    representativeName: sig[0]?.name ?? "",
    representativePosition: sig[0]?.position ?? "",
    representativeName2: sig[1]?.name ?? "",
    representativePosition2: sig[1]?.position ?? "",
    email: inv.email ?? contacts.find((c) => c.email)?.email ?? "",
  };
}

/**
 * What is still missing before the NDA can be drafted and sent (same rules as the public form).
 * An empty list means the investor is complete.
 */
export function missingNdaFields(v: LpValues): string[] {
  const missing: string[] = [];
  if (v.counterpartyType === "individual") {
    if (!v.firstName) missing.push("First name");
    if (!v.lastName) missing.push("Last name");
    if (!v.placeAddress) missing.push("Address");
  } else {
    if (!v.companyName) missing.push("Company name");
    if (!v.legalForm) missing.push("Legal form");
    if (!v.jurisdiction) missing.push("Jurisdiction");
    if (!v.placeAddress) missing.push("Registered address");
    if (!v.registrationAgency) missing.push("Registration agency");
    if (!v.registrationNumber) missing.push("Registration number");
    if (!v.representativeName) missing.push("Signatory name");
    if (!v.representativePosition) missing.push("Signatory position");
  }
  if (!v.email) missing.push("Email");
  return missing;
}

/** The investor's own columns from the flat form (company-only fields are cleared for individuals). */
export function lpValuesToInvestorRow(v: LpValues) {
  const r = lpValuesToRow(v);
  return {
    counterparty_type: r.counterparty_type,
    first_name: r.first_name,
    last_name: r.last_name,
    company_name: r.company_name,
    legal_form: r.legal_form,
    jurisdiction: r.jurisdiction,
    place_address: r.place_address,
    registration_agency: r.registration_agency,
    registration_number: r.registration_number,
    tax_id: r.tax_id,
    email: r.email,
  };
}

type Db = Pick<SupabaseClient, "from">;

/** Keeps the first two signatory contacts in line with the form's signatory fields. */
async function syncSignatories(db: Db, investorId: string, v: LpValues): Promise<string | null> {
  const { data, error } = await db
    .from("investor_contacts")
    .select("*")
    .eq("investor_id", investorId)
    .eq("is_signatory", true)
    .order("created_at");
  if (error) return error.message;
  const existing = (data as InvestorContact[]) ?? [];
  const wanted = [
    { name: v.representativeName.trim(), position: v.representativePosition.trim() },
    { name: v.representativeName2.trim(), position: v.representativePosition2.trim() },
  ];
  for (let i = 0; i < wanted.length; i++) {
    const w = wanted[i];
    const cur = existing[i];
    if (w.name) {
      const res = cur
        ? await db.from("investor_contacts").update({ name: w.name, position: w.position || null }).eq("id", cur.id)
        : await db.from("investor_contacts").insert({
            investor_id: investorId,
            name: w.name,
            position: w.position || null,
            is_signatory: true,
          });
      if (res.error) return res.error.message;
    } else if (cur) {
      // Cleared: keep the person as a contact, they just no longer sign.
      const res = await db.from("investor_contacts").update({ is_signatory: false }).eq("id", cur.id);
      if (res.error) return res.error.message;
    }
  }
  return null;
}

/**
 * Saves the investor's details, then refreshes the deals' NDAs that are still drafts
 * (sent or signed NDAs are a record of what was agreed and are never rewritten).
 * Returns an error message, or null.
 */
export async function saveInvestorValues(db: Db, investorId: string, v: LpValues): Promise<string | null> {
  const up = await db
    .from("investors")
    .update({ ...lpValuesToInvestorRow(v), updated_at: new Date().toISOString() })
    .eq("id", investorId);
  if (up.error) return up.error.message;

  const sig = await syncSignatories(db, investorId, v);
  if (sig) return sig;

  const nd = await db.from("ndas").update(lpValuesToRow(v)).eq("investor_id", investorId).eq("status", "Draft");
  return nd.error?.message ?? null;
}

/** Creates an investor with its signatories. Returns the new id, or an error. */
export async function createInvestor(
  db: Db,
  v: LpValues,
  extra: { tier: Tier | null; salesId: string | null }
): Promise<{ id: string } | { error: string }> {
  const { data, error } = await db
    .from("investors")
    .insert({ ...lpValuesToInvestorRow(v), tier: extra.tier, sales_id: extra.salesId })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "Could not add the investor." };
  const sig = await syncSignatories(db, data.id as string, v);
  if (sig) return { error: sig };
  return { id: data.id as string };
}

export const LINK_VALID_DAYS = 7;

export function newLinkToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
