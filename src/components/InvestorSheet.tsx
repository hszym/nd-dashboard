"use client";

import { useState } from "react";
import {
  supabase,
  Case,
  CaseDocument,
  LP_STATUSES,
  LpStatus,
  Nda,
  Tier,
  TIERS,
} from "@/lib/supabase";
import {
  activeLink,
  INTEREST_OPTIONS,
  Investor,
  InvestorContact,
  InvestorInterest,
  InvestorLink,
  InterestLevel,
  interestOption,
  investorToLpValues,
  LINK_VALID_DAYS,
  linkState,
  newLinkToken,
  saveInvestorValues,
} from "@/lib/investors";
import { lpValuesToRow, LpValues, validateLp } from "@/lib/lp";
import { ndaMailtoLink } from "@/lib/nda-email";
import { TeamMember } from "@/lib/tasks";
import { formatDate } from "@/lib/utils";
import CaseLogo from "@/components/CaseLogo";
import LpFields from "@/components/LpFields";
import NdaStatusBadge from "@/components/NdaStatusBadge";

export type Deal = Pick<Case, "id" | "slug" | "name" | "logo_url" | "brand_colors" | "stage">;
export type ClientDoc = Pick<CaseDocument, "id" | "case_id" | "type" | "file_url" | "mirror_path">;
export type Readiness = "missing" | "ready" | "signed";

export function ReadinessBadge({ readiness, missing }: { readiness: Readiness; missing: number }) {
  const map: Record<Readiness, { label: string; tone: string }> = {
    signed: { label: "NDA signed", tone: "bg-emerald-100 text-emerald-700" },
    ready: { label: "NDA ready", tone: "bg-sky-100 text-sky-700" },
    missing: { label: `${missing} missing`, tone: "bg-amber-100 text-amber-800" },
  };
  const m = map[readiness];
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${m.tone}`}>{m.label}</span>;
}

const label = "mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500";
const smallBtn =
  "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40";

/** One investor in full: contacts, NDA completeness + link, and its interest in every deal. */
export default function InvestorSheet({
  investor,
  contacts,
  ndas,
  interests,
  links,
  missing,
  deals,
  docs,
  sales,
  canEdit,
  canAssign,
  onChanged,
}: {
  investor: Investor;
  contacts: InvestorContact[];
  ndas: Nda[];
  interests: InvestorInterest[];
  links: InvestorLink[];
  missing: string[];
  deals: Record<string, Deal>;
  docs: ClientDoc[];
  sales: TeamMember[];
  canEdit: boolean;
  canAssign: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const [error, setError] = useState<string | null>(null);
  const signed = ndas.some((n) => n.status === "Signed");

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    setError(null);
    const { error: err } = await p;
    if (err) setError(err.message);
    await onChanged();
  }

  return (
    <div className="space-y-6 text-sm">
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <span className={label}>Type</span>
          <p className="py-2 font-medium text-slate-900">
            {investor.counterparty_type === "company" ? "Company" : "Individual"}
          </p>
        </div>
        <label className="block">
          <span className={label}>Tier</span>
          <select
            className="input"
            value={investor.tier ?? ""}
            disabled={!canEdit}
            onChange={(e) =>
              run(
                supabase
                  .from("investors")
                  .update({ tier: e.target.value ? (Number(e.target.value) as Tier) : null })
                  .eq("id", investor.id)
              )
            }
          >
            <option value="">Not set</option>
            {TIERS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>Sales</span>
          {canAssign ? (
            <select
              className="input"
              value={investor.sales_id ?? ""}
              onChange={(e) =>
                run(supabase.from("investors").update({ sales_id: e.target.value || null }).eq("id", investor.id))
              }
            >
              <option value="">Nobody yet</option>
              {sales.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="py-2 font-medium text-slate-900">{sales.find((m) => m.id === investor.sales_id)?.name ?? "—"}</p>
          )}
        </label>
      </div>

      <NdaSection
        investor={investor}
        contacts={contacts}
        links={links}
        missing={missing}
        signed={signed}
        canEdit={canEdit}
        onChanged={onChanged}
      />

      <ContactsSection investor={investor} contacts={contacts} canEdit={canEdit} onChanged={onChanged} />

      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Deals</h3>
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
          {Object.values(deals).map((d) => (
            <DealRow
              key={d.id}
              deal={d}
              investor={investor}
              contacts={contacts}
              nda={ndas.find((n) => n.case_id === d.id) ?? null}
              interest={interests.find((i) => i.case_id === d.id) ?? null}
              docs={docs.filter((x) => x.case_id === d.id)}
              missing={missing}
              canEdit={canEdit}
              onChanged={onChanged}
              setError={setError}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// NDA completeness, editing, and the link the investor fills in
// ---------------------------------------------------------------------------

function NdaSection({
  investor,
  contacts,
  links,
  missing,
  signed,
  canEdit,
  onChanged,
}: {
  investor: Investor;
  contacts: InvestorContact[];
  links: InvestorLink[];
  missing: string[];
  signed: boolean;
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<LpValues>(() => investorToLpValues(investor, contacts));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const state = linkState(links);
  const active = activeLink(links);
  const linkFor = (token: string) => `${window.location.origin}/lp-request/${token}`;

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(linkFor(token));
      setCopied(token);
      setTimeout(() => setCopied((c) => (c === token ? null : c)), 2500);
    } catch {
      window.prompt("Copy this link", linkFor(token));
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    const token = newLinkToken();
    const { error: err } = await supabase.from("lp_requests").insert({ investor_id: investor.id, token });
    setBusy(false);
    if (err) return setError(err.message);
    await onChanged();
    await copy(token);
  }

  async function revoke(l: InvestorLink) {
    await supabase.from("lp_requests").update({ status: "revoked" }).eq("id", l.id);
    await onChanged();
  }

  async function save() {
    const problem = validateLp(values, false);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const err = await saveInvestorValues(supabase, investor.id, values);
    setBusy(false);
    if (err) return setError(err);
    setEditing(false);
    await onChanged();
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">NDA details</h3>
        {canEdit && !signed && !editing && (
          <button
            type="button"
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
            onClick={() => {
              setValues(investorToLpValues(investor, contacts));
              setEditing(true);
            }}
          >
            Edit details
          </button>
        )}
      </div>

      {editing ? (
        <div className="space-y-4">
          <LpFields values={values} onChange={setValues} strict flagEmpty />
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={save} className="rounded-full bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50">
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className={smallBtn}>
              Cancel
            </button>
          </div>
          <p className="text-xs text-slate-500">Draft NDAs for this investor are updated too. Sent or signed ones are left as they are.</p>
        </div>
      ) : missing.length === 0 ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-emerald-800">
          {signed ? "NDA signed. Details are locked." : "We have everything needed to draft and send the NDA."}
        </p>
      ) : (
        <div className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
          <p className="font-medium">Missing to draft the NDA:</p>
          <p className="mt-0.5">{missing.join(" · ")}</p>
        </div>
      )}

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>}

      {!editing && (
        <div className="space-y-2 rounded-2xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium text-slate-900">Let the investor fill it in</p>
              <p className="text-xs text-slate-500">
                A private link, pre-filled with what we have. Valid {LINK_VALID_DAYS} days
                {signed ? "; not available once the NDA is signed." : ", editable until the NDA is signed."}
              </p>
            </div>
            <button type="button" className={smallBtn} disabled={!canEdit || signed || busy} onClick={generate}>
              {active ? "New link" : "Generate link"}
            </button>
          </div>
          {active && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span>
                {state === "submitted"
                  ? `Details received ${formatDate((active.submitted_at ?? active.created_at).slice(0, 10))}`
                  : state === "opened"
                    ? "Opened, not submitted yet"
                    : "Sent, not opened yet"}
                {" · expires "}
                {formatDate(active.expires_at.slice(0, 10))}
              </span>
              <span className="flex gap-3">
                <button type="button" className="font-medium text-slate-700 hover:text-slate-900" onClick={() => copy(active.token)}>
                  {copied === active.token ? "Copied" : "Copy link"}
                </button>
                {canEdit && (
                  <button type="button" className="text-slate-400 hover:text-red-500" onClick={() => revoke(active)}>
                    Revoke
                  </button>
                )}
              </span>
            </div>
          )}
          {!active && state === "expired" && <p className="text-xs text-slate-500">The last link expired.</p>}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

function ContactsSection({
  investor,
  contacts,
  canEdit,
  onChanged,
}: {
  investor: Investor;
  contacts: InvestorContact[];
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add() {
    if (!name.trim()) return;
    const { error: err } = await supabase
      .from("investor_contacts")
      .insert({ investor_id: investor.id, name: name.trim() });
    if (err) return setError(err.message);
    setName("");
    await onChanged();
  }

  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {investor.counterparty_type === "company" ? "People" : "Contacts"}
      </h3>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>}
      {contacts.length === 0 && <p className="text-slate-500">No contact yet.</p>}
      <ul className="space-y-2">
        {contacts.map((c) => (
          <ContactRow key={`${c.id}-${c.name}-${c.position}-${c.email}-${c.phone}-${c.is_signatory}`} contact={c} canEdit={canEdit} onChanged={onChanged} />
        ))}
      </ul>
      {canEdit && (
        <div className="flex gap-2">
          <input
            className="input"
            placeholder="Add a person (name)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          <button type="button" className={smallBtn} onClick={add} disabled={!name.trim()}>
            Add
          </button>
        </div>
      )}
    </section>
  );
}

function ContactRow({
  contact,
  canEdit,
  onChanged,
}: {
  contact: InvestorContact;
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const [v, setV] = useState({
    name: contact.name,
    position: contact.position ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
  });

  async function save() {
    if (!v.name.trim()) return;
    const same =
      v.name === contact.name &&
      v.position === (contact.position ?? "") &&
      v.email === (contact.email ?? "") &&
      v.phone === (contact.phone ?? "");
    if (same) return;
    await supabase
      .from("investor_contacts")
      .update({ name: v.name.trim(), position: v.position.trim() || null, email: v.email.trim() || null, phone: v.phone.trim() || null })
      .eq("id", contact.id);
    await onChanged();
  }

  const field = (key: keyof typeof v, placeholder: string) => (
    <input
      className="input"
      placeholder={placeholder}
      value={v[key]}
      disabled={!canEdit}
      onChange={(e) => setV({ ...v, [key]: e.target.value })}
      onBlur={save}
    />
  );

  return (
    <li className="space-y-2 rounded-2xl border border-slate-200 p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {field("name", "Name")}
        {field("position", "Position")}
        {field("email", "Email")}
        {field("phone", "Phone")}
      </div>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={contact.is_signatory}
            disabled={!canEdit}
            onChange={async (e) => {
              await supabase.from("investor_contacts").update({ is_signatory: e.target.checked }).eq("id", contact.id);
              await onChanged();
            }}
          />
          Signs the NDA
        </label>
        {canEdit && (
          <button
            type="button"
            className="text-xs text-slate-400 hover:text-red-500"
            onClick={async () => {
              await supabase.from("investor_contacts").delete().eq("id", contact.id);
              await onChanged();
            }}
          >
            Remove
          </button>
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// One deal in the matrix
// ---------------------------------------------------------------------------

function DealRow({
  deal,
  investor,
  contacts,
  nda,
  interest,
  docs,
  missing,
  canEdit,
  onChanged,
  setError,
}: {
  deal: Deal;
  investor: Investor;
  contacts: InvestorContact[];
  nda: Nda | null;
  interest: InvestorInterest | null;
  docs: ClientDoc[];
  missing: string[];
  canEdit: boolean;
  onChanged: () => Promise<void> | void;
  setError: (m: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const opt = interestOption(interest?.level);

  async function setLevel(level: InterestLevel | "") {
    setError(null);
    const res = level
      ? await supabase
          .from("investor_interests")
          .upsert(
            { investor_id: investor.id, case_id: deal.id, level, source: "manual", meeting_id: null, updated_at: new Date().toISOString() },
            { onConflict: "investor_id,case_id" }
          )
      : await supabase.from("investor_interests").delete().eq("investor_id", investor.id).eq("case_id", deal.id);
    if (res.error) setError(res.error.message);
    await onChanged();
  }

  async function createNda() {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("ndas")
      .insert({
        case_id: deal.id,
        investor_id: investor.id,
        ...lpValuesToRow(investorToLpValues(investor, contacts)),
        sales_id: investor.sales_id,
        tier: investor.tier,
        lp_status: "Contacted",
        status: "Draft",
      })
      .select("id")
      .single();
    if (err || !data) {
      setBusy(false);
      return setError(err?.message ?? "Could not create the NDA.");
    }
    // Same best-effort PDF render as adding an LP from a deal.
    try {
      await fetch("/api/ndas/generate-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: data.id }),
      });
    } catch {
      // The download route renders it on first request instead.
    }
    setBusy(false);
    await onChanged();
  }

  return (
    <li className="space-y-2 px-3 py-3">
      <div className="flex items-center gap-3">
        <CaseLogo project={deal as Case} className="h-8 w-8 shrink-0 rounded-lg" monogramClassName="text-xs" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900">{deal.name}</p>
          {interest?.source === "meeting" && (
            <p className="text-xs text-slate-400">From a meeting, {formatDate(interest.updated_at.slice(0, 10))}</p>
          )}
        </div>
        <select
          className={`rounded-full border-0 px-3 py-1.5 text-xs font-medium ${opt.tone}`}
          value={interest?.level ?? ""}
          disabled={!canEdit}
          aria-label={`Interest in ${deal.name}`}
          onChange={(e) => setLevel(e.target.value as InterestLevel | "")}
        >
          {INTEREST_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {(nda || interest) && (
        <div className="flex flex-wrap items-center gap-2 pl-11">
          {nda ? (
            <>
              <NdaStatusBadge status={nda.status} />
              <select
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                value={nda.lp_status}
                disabled={!canEdit}
                aria-label="Pipeline status"
                onChange={async (e) => {
                  await supabase.from("ndas").update({ lp_status: e.target.value as LpStatus }).eq("id", nda.id);
                  await onChanged();
                }}
              >
                {LP_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <a href={`/api/ndas/generate?id=${nda.id}&format=pdf`} target="_blank" rel="noreferrer" className={smallBtn}>
                NDA PDF
              </a>
              <a href={ndaMailtoLink(nda, deal.name)} className={smallBtn}>
                Draft NDA email
              </a>
            </>
          ) : (
            <button
              type="button"
              className={smallBtn}
              disabled={!canEdit || busy || missing.length > 0}
              title={missing.length > 0 ? `Missing: ${missing.join(", ")}` : undefined}
              onClick={createNda}
            >
              {busy ? "Creating…" : "Create NDA"}
            </button>
          )}
          {docs.map((d) => (
            <a
              key={d.id}
              href={d.mirror_path ? `/api/documents/${d.id}/open` : d.file_url!}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-slate-500 underline hover:text-slate-900"
            >
              {d.type} ↗
            </a>
          ))}
        </div>
      )}
    </li>
  );
}
