"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  supabase,
  activeDocuments,
  type CaseDocument,
  type CaseRound,
  type DocumentType,
  type Nda,
} from "@/lib/supabase";
import { createShareLink, shareExpiry, type Meeting, type MeetingInterest } from "@/lib/meetings";
import { investorName, type Investor, type InvestorContact } from "@/lib/investors";
import { attachmentFileName, buildIntroEml } from "@/lib/intro-email";
import { useDeals, type DealLite } from "@/lib/use-deals";
import { useViewer } from "@/lib/viewer";

/** What may go out before an NDA, and what only after it (with the data room link). */
const OPEN_TYPES: DocumentType[] = ["2-pager", "Deck"];
const NDA_TYPES: DocumentType[] = ["Executive Summary"];
/** Above this, many mail servers refuse the message. */
const SIZE_WARNING = 20 * 1024 * 1024;

type Mode = "all" | "each";
type Loaded = File | "loading" | "error";
type Data = {
  meeting: Meeting;
  interests: MeetingInterest[];
  investor: Investor | null;
  contacts: InvestorContact[];
  documents: CaseDocument[];
  rounds: CaseRound[];
  ndas: Nda[];
};
type Doc = { id: string; type: DocumentType; url: string | null; locked: boolean };

const docUrl = (d: CaseDocument) =>
  d.attachment_url ?? (d.mirror_path ? `/api/documents/${d.id}/open` : null);

const dataRoomKey = (caseId: string) => `nd-dataroom-${caseId}`;

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** The email after a meeting: one for all the deals they liked, or one per deal. Nothing is sent from here. */
export default function FollowupEmailPage() {
  const { id } = useParams<{ id: string }>();
  const { caps } = useViewer();
  const { deals, presentations } = useDeals();
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("all");
  // Choices that differ from the defaults.
  const [dealChoice, setDealChoice] = useState<Record<string, boolean>>({});
  const [docChoice, setDocChoice] = useState<Record<string, boolean>>({});
  const [dataRooms, setDataRooms] = useState<Record<string, string>>({});
  const [to, setTo] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, Loaded>>({});
  const requested = useRef(new Set<string>());

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      supabase.from("meetings").select("*").eq("id", id).maybeSingle(),
      supabase.from("meeting_interests").select("*").eq("meeting_id", id).in("level", ["interested", "maybe"]),
    ]);
    if (!m.data) return setLoadError("Meeting not found.");
    const meeting = m.data as Meeting;
    const interests = (i.data as MeetingInterest[]) ?? [];
    const caseIds = interests.map((x) => x.case_id);
    const inv = meeting.investor_id;
    const [investor, contacts, documents, rounds, ndas] = await Promise.all([
      inv ? supabase.from("investors").select("*").eq("id", inv).maybeSingle() : null,
      inv ? supabase.from("investor_contacts").select("*").eq("investor_id", inv).order("created_at") : null,
      supabase.from("documents").select("*").in("case_id", caseIds),
      supabase.from("case_rounds").select("*").in("case_id", caseIds),
      inv ? supabase.from("ndas").select("*").eq("investor_id", inv) : null,
    ]);
    if (documents.error) return setLoadError(documents.error.message);
    setDataRooms(
      Object.fromEntries(caseIds.map((c) => [c, window.localStorage.getItem(dataRoomKey(c)) ?? ""]))
    );
    setData({
      meeting,
      interests,
      investor: (investor?.data as Investor | null) ?? null,
      contacts: (contacts?.data as InvestorContact[] | null) ?? [],
      documents: (documents.data as CaseDocument[]) ?? [],
      rounds: (rounds.data as CaseRound[]) ?? [],
      ndas: (ndas?.data as Nda[] | null) ?? [],
    });
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  const rows = (data?.interests ?? [])
    .map((interest) => {
      const deal = deals?.find((d) => d.id === interest.case_id);
      if (!data || !deal) return null;
      const signed = data.ndas.some(
        (n) =>
          n.case_id === deal.id &&
          (n.status === "Signed" || n.lp_status === "NDA signed" || n.lp_status === "Invested")
      );
      const current = activeDocuments(
        data.documents.filter((d) => d.case_id === deal.id),
        data.rounds.filter((r) => r.case_id === deal.id)
      );
      const docs: Doc[] = [...OPEN_TYPES, ...NDA_TYPES].map((type) => {
        const d = current.find((x) => x.type === type);
        return {
          id: d?.id ?? `${deal.id}-${type}`,
          type,
          url: d ? docUrl(d) : null,
          locked: NDA_TYPES.includes(type) && !signed,
        };
      });
      const included = dealChoice[deal.id] ?? interest.level === "interested";
      const chosen = docs.filter((d) => d.url && !d.locked && (docChoice[d.id] ?? true));
      return { interest, deal, signed, docs, included, chosen };
    })
    .filter((r) => r !== null);

  const picked = rows.filter((r) => r.included);
  const wanted = picked.flatMap((r) => r.chosen.map((d) => ({ ...d, deal: r.deal })));
  const wantedKey = wanted.map((d) => d.id).join(",");

  const fetchFile = useCallback(async (doc: Doc, deal: DealLite) => {
    requested.current.add(doc.id);
    setFiles((f) => ({ ...f, [doc.id]: "loading" }));
    try {
      const res = await fetch(doc.url!);
      if (!res.ok) throw new Error(String(res.status));
      const file = new File([await res.arrayBuffer()], attachmentFileName(deal.name, doc.type), {
        type: "application/pdf",
      });
      setFiles((f) => ({ ...f, [doc.id]: file }));
    } catch {
      requested.current.delete(doc.id);
      setFiles((f) => ({ ...f, [doc.id]: "error" }));
    }
  }, []);

  // PDFs are fetched as soon as they are ticked: a phone only shares files right after a tap.
  useEffect(() => {
    for (const d of wanted) if (!requested.current.has(d.id)) fetchFile(d, d.deal);
    // `wantedKey` stands for `wanted`, which is a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey, fetchFile]);

  if (loadError) return <p className="py-24 text-center text-sm text-slate-500">{loadError}</p>;
  if (!data || !deals) return <p className="py-24 text-center text-sm text-slate-500">Loading…</p>;

  const { meeting, investor, contacts } = data;
  const contact = contacts.find((c) => c.email) ?? contacts[0];
  const firstName =
    investor?.counterparty_type === "individual" ? investor.first_name : contact?.name.split(/\s+/)[0];
  const recipient = to ?? investor?.email ?? contact?.email ?? "";
  const metOn = meeting.held_at
    ? ` on ${new Date(meeting.held_at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`
    : "";

  function draft(list: typeof picked) {
    const one = list.length === 1;
    const attached = list.some((r) => r.chosen.length > 0);
    const lines = [
      firstName ? `Dear ${firstName},` : "Hello,",
      "",
      `Thank you for your time${metOn ? ` when we met${metOn}` : ""}. As discussed, here is some information on ${
        one ? "the opportunity" : "the opportunities"
      } that caught your interest:`,
      "",
      ...list.flatMap((r) => {
        const pitch = presentations[r.deal.id]?.pitch;
        const room = r.signed ? dataRooms[r.deal.id]?.trim() : "";
        return [
          `• ${r.deal.name}${pitch ? `: ${pitch}` : ""}`,
          ...(room ? [`  Data room: ${room}`] : []),
        ];
      }),
      ...(attached ? ["", "You will find the documents attached."] : []),
      ...(list.some((r) => !r.signed)
        ? ["", "We will be happy to share the executive summary and data room once the NDA is signed."]
        : []),
      "",
      "I remain at your disposal for any questions.",
      "",
      "Best regards,",
    ];
    return {
      subject: one ? `${list[0].deal.name}: following our meeting` : "Following our meeting",
      body: lines.join("\n"),
    };
  }

  const emails =
    picked.length === 0 ? [] : mode === "all" ? [picked] : picked.map((r) => [r]);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/meetings/${meeting.id}`} className="text-sm text-slate-500 hover:text-slate-800">
        ← Meeting
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Follow-up email</h1>
      <p className="mt-1 text-sm text-slate-500">
        {investor ? investorName(investor) : meeting.prospect_name}. You check it and send it from your own mail.
      </p>

      {rows.length === 0 && (
        <p className="glass mt-6 rounded-[2rem] p-10 text-center text-sm text-slate-500">
          No deal is marked “Interested” or “Maybe” yet. Save the meeting recap first.
        </p>
      )}

      {!meeting.investor_id && rows.length > 0 && (
        <p className="mt-4 rounded-2xl bg-amber-100/70 p-3 text-sm text-amber-900">
          This meeting is not linked to an investor, so no NDA can be found.{" "}
          <Link href={`/meetings/${meeting.id}`} className="underline">
            Link it
          </Link>
        </p>
      )}

      <ul className="mt-6 space-y-3">
        {rows.map((r) => (
          <li key={r.deal.id} className="glass rounded-[1.5rem] p-4">
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={r.included}
                onChange={(e) => setDealChoice((s) => ({ ...s, [r.deal.id]: e.target.checked }))}
              />
              <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{r.deal.name}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  r.interest.level === "interested" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                {r.interest.level === "interested" ? "Interested" : "Maybe"}
              </span>
              <span className="text-xs text-slate-500">{r.signed ? "NDA signed" : "No NDA"}</span>
            </label>

            {r.included && (
              <div className="mt-3 space-y-2 pl-7">
                <div className="flex flex-wrap gap-2">
                  {r.docs.map((d) => {
                    const on = r.chosen.some((c) => c.id === d.id);
                    const file = on ? files[d.id] : undefined;
                    return (
                      <button
                        key={d.type}
                        type="button"
                        disabled={d.locked || !d.url}
                        aria-pressed={on}
                        onClick={() => setDocChoice((s) => ({ ...s, [d.id]: !on }))}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${
                          on ? "bg-slate-900 text-white" : "bg-white/70 text-slate-700"
                        }`}
                      >
                        {d.type}
                        {d.locked ? " · after NDA" : !d.url ? " · no PDF" : ""}
                        {file === "loading" ? " · …" : file instanceof File ? ` · ${mb(file.size)}` : ""}
                      </button>
                    );
                  })}
                </div>
                {r.chosen.some((d) => files[d.id] === "error") && (
                  <button
                    type="button"
                    onClick={() =>
                      r.chosen.filter((d) => files[d.id] === "error").forEach((d) => fetchFile(d, r.deal))
                    }
                    className="text-xs font-medium text-red-700 underline"
                  >
                    A PDF could not be downloaded. Try again
                  </button>
                )}
                {r.signed && (
                  <input
                    type="url"
                    value={dataRooms[r.deal.id] ?? ""}
                    onChange={(e) => {
                      setDataRooms((s) => ({ ...s, [r.deal.id]: e.target.value }));
                      window.localStorage.setItem(dataRoomKey(r.deal.id), e.target.value);
                    }}
                    placeholder="Data room link (optional)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                  />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      {rows.length > 0 && (
        <>
          <div className="mt-6 flex flex-wrap gap-2">
            {(
              [
                ["all", "One email with everything"],
                ["each", "One email per project"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`rounded-full px-4 py-1.5 text-sm font-medium ${
                  mode === value ? "bg-slate-900 text-white" : "bg-white/70 text-slate-700 hover:bg-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="mt-4 block text-sm font-medium text-slate-900">
            To
            <input
              type="email"
              value={recipient}
              onChange={(e) => setTo(e.target.value)}
              placeholder="Their email"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal focus:border-slate-400 focus:outline-none"
            />
          </label>
        </>
      )}

      {emails.map((list) => {
        const docs = list.flatMap((r) => r.chosen);
        const ready = docs.every((d) => files[d.id] instanceof File);
        return (
          <EmailDraft
            // Switching format or deals starts from the suggested text again.
            key={`${mode}:${list.map((r) => r.deal.id).join(",")}`}
            suggested={draft(list)}
            linkText={
              list.some((r) => presentations[r.deal.id]?.status === "approved")
                ? async () => {
                    const link = await createShareLink(meeting.id, list.map((r) => r.deal.id));
                    return `You can also view the presentation${link.count === 1 ? "" : "s"} online until ${shareExpiry(link.expiresAt)}:\n${link.url}`;
                  }
                : null
            }
            to={recipient}
            files={ready ? docs.map((d) => files[d.id] as File) : null}
            onDone={
              caps.canEditContent
                ? async () => {
                    const now = new Date().toISOString();
                    const { error } = await supabase
                      .from("meeting_interests")
                      .update({ followup_status: "done", followup_done_at: now, updated_at: now })
                      .in("id", list.map((r) => r.interest.id));
                    return error?.message ?? null;
                  }
                : null
            }
          />
        );
      })}
    </div>
  );
}

function EmailDraft({
  suggested,
  to,
  files,
  onDone,
  linkText,
}: {
  suggested: { subject: string; body: string };
  /** Creates a 48-hour link and returns the paragraph for it; null when there is nothing to link. */
  linkText: (() => Promise<string>) | null;
  to: string;
  /** Null while the PDFs are still downloading (or one failed). */
  files: File[] | null;
  onDone: (() => Promise<string | null>) | null;
}) {
  const [subjectEdit, setSubject] = useState<string | null>(null);
  const [bodyEdit, setBody] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [link, setLink] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  // The link goes just before the closing lines.
  const withLink = (text: string, paragraph: string) => {
    const at = text.lastIndexOf("\n\nI remain");
    return at < 0 ? `${text}\n\n${paragraph}` : `${text.slice(0, at)}\n\n${paragraph}${text.slice(at)}`;
  };

  const subject = subjectEdit ?? suggested.subject;
  const body = bodyEdit ?? (link ? withLink(suggested.body, link) : suggested.body);

  async function addLink() {
    setLinking(true);
    try {
      const paragraph = await linkText!();
      setLink(paragraph);
      if (bodyEdit !== null) setBody(withLink(bodyEdit, paragraph));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not create the link.");
    }
    setLinking(false);
  }
  const size = files?.reduce((sum, f) => sum + f.size, 0) ?? 0;

  async function downloadEml(list: File[]) {
    const attachments = await Promise.all(
      list.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
    );
    const eml = buildIntroEml(to.trim(), subject, body, attachments);
    const url = URL.createObjectURL(new Blob([eml], { type: "message/rfc822" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${subject}.eml`.replace(/[\\/:*?"<>|]+/g, "-");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function onComputer() {
    if (!files) return;
    await downloadEml(files);
    setOpened(true);
    setNotice("Open the downloaded file in Outlook, check it and send it.");
  }

  async function onPhone() {
    if (!files) return;
    const share = files.length ? { files, title: subject, text: body } : { title: subject, text: body };
    if (navigator.canShare?.(share)) {
      // The share sheet takes no recipient, and mail apps often drop the subject.
      navigator.clipboard?.writeText(subject).catch(() => {});
      try {
        await navigator.share(share);
        setOpened(true);
        setNotice(`Add ${to.trim() || "the recipient"} and paste the subject (copied), then send it.`);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await downloadEml(files);
    setOpened(true);
    setNotice("This device can't open the share sheet, so the email was downloaded instead.");
  }

  async function markDone() {
    const error = await onDone!();
    if (error) return setNotice(error);
    setDone(true);
  }

  return (
    <section className="glass mt-4 rounded-[1.75rem] p-5">
      <input
        aria-label="Subject"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold focus:border-slate-400 focus:outline-none"
      />
      <textarea
        aria-label="Email text"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={Math.min(18, body.split("\n").length + 2)}
        className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
      />
      {(subjectEdit !== null || bodyEdit !== null) && (
        <button
          type="button"
          onClick={() => {
            setSubject(null);
            setBody(null);
          }}
          className="text-xs text-slate-500 underline"
        >
          Back to the suggested text
        </button>
      )}

      {linkText && !link && (
        <button
          type="button"
          disabled={linking}
          onClick={addLink}
          className="mt-2 block text-xs font-medium text-slate-800 underline disabled:opacity-40"
        >
          {linking ? "Creating the link…" : "Add a 48 h link to the presentations"}
        </button>
      )}
      <p className="mt-2 text-xs text-slate-500">
        {!files
          ? "Preparing the PDFs…"
          : files.length === 0
            ? "No attachment."
            : `${files.length} attachment${files.length === 1 ? "" : "s"}, ${mb(size)}: ${files.map((f) => f.name).join(", ")}`}
      </p>
      {size > SIZE_WARNING && (
        <p className="mt-1 text-xs text-amber-800">
          This may be too big for email. Try one email per project, or untick a deck.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!files}
          onClick={onComputer}
          className="rounded-full bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-40"
        >
          Open on my computer
        </button>
        <button
          type="button"
          disabled={!files}
          onClick={onPhone}
          className="rounded-full bg-white/80 px-5 py-2.5 text-sm font-medium text-slate-900 hover:bg-white disabled:opacity-40"
        >
          On my phone
        </button>
        {opened && onDone && (
          <button
            type="button"
            disabled={done}
            onClick={markDone}
            className="rounded-full px-4 py-2 text-sm font-medium text-emerald-800 underline disabled:no-underline"
          >
            {done ? "Follow-up marked done ✓" : "I sent it: mark follow-up done"}
          </button>
        )}
      </div>
      {notice && <p className="mt-2 text-xs text-emerald-700">{notice}</p>}
    </section>
  );
}
