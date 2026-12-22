"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  supabase,
  Case,
  CaseDocument,
  CaseRound,
  Nda,
  activeDocuments,
  isDocumentReady,
  isUnreviewed,
} from "@/lib/supabase";
import StageBadge from "@/components/StageBadge";
import CaseLogo from "@/components/CaseLogo";
import Sheet from "@/components/Sheet";
import DocumentList from "@/components/DocumentList";
import CaseEditForm from "@/components/CaseEditForm";
import BrandKit from "@/components/BrandKit";
import { StandingTile, StandingDetail } from "@/components/StandingSummary";
import { TeamMember, loadSales } from "@/lib/tasks";
import SendNdaPanel from "@/components/SendNdaPanel";
import AddInfoPanel from "@/components/AddInfoPanel";
import InboxReview from "@/components/InboxReview";
import CaseTrack from "@/components/CaseTrack";
import WorkspaceLink from "@/components/WorkspaceLink";
import { formatAmount, formatDate } from "@/lib/utils";
import { useViewer } from "@/lib/viewer";
import { useIsDesktop } from "@/lib/useIsDesktop";

type SheetKey = "standing" | "documents" | "nda" | "add" | null;

// The pages sit side by side, so the row is as tall as the tallest one. A page
// that is not showing is cut to about one screen so the visible page never
// scrolls into empty space below its content.
const INACTIVE_CLIP = (inactive: boolean) =>
  inactive ? "max-h-[calc(100svh-6rem)] overflow-hidden" : "";

const CARD =
  "rounded-[1.75rem] bg-white p-5 text-slate-900 shadow-[0_12px_32px_-20px_rgba(15,23,42,0.3)]";

/**
 * Deal page. On phones: swipeable pages in the dark glass style of the home carousel, with
 * light sheets for the forms and lists. On desktop: tabs, with the overview in two columns.
 * The deal's internal tracker and open questions now live in its Workspace (linked here).
 */
export default function DealPager({
  caseData,
  documents,
  rounds,
  onUpdateDocument,
  onReload,
  onDeleted,
}: {
  caseData: Case;
  documents: CaseDocument[];
  rounds: CaseRound[];
  onUpdateDocument: (
    doc: CaseDocument,
    patch: Partial<Pick<CaseDocument, "file_url" | "attachment_url">>
  ) => void;
  onReload: () => void;
  onDeleted: () => void;
}) {
  const { caps, role, userId } = useViewer();
  const isDesktop = useIsDesktop();
  const isSales = role === "sales";
  const pages = isSales ? (["Overview", "Investors"] as const) : (["Overview", "Details"] as const);

  const trackRef = useRef<HTMLDivElement>(null);
  const raf = useRef<number | null>(null);
  const pageRef = useRef(0);
  const settle = useRef<number | null>(null);
  const touching = useRef(false);
  const [page, setPage] = useState(0);
  const [settledPage, setSettledPage] = useState(0);
  const [sheet, setSheet] = useState<SheetKey>(null);
  const [editing, setEditing] = useState(false);
  const [inboxKey, setInboxKey] = useState(0);
  const [allLps, setAllLps] = useState<Nda[] | null>(null);
  // The people who can sell: one column each in the investors table of "Where do we stand".
  const [allSales, setAllSales] = useState<TeamMember[]>([]);

  useEffect(() => {
    loadSales().then(setAllSales);
  }, []);

  const loadLps = useCallback(async () => {
    const { data } = await supabase
      .from("ndas")
      .select("*")
      .eq("case_id", caseData.id)
      .order("created_at", { ascending: false });
    setAllLps((data as Nda[]) ?? []);
  }, [caseData.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    loadLps();
  }, [loadLps]);

  // A salesperson only counts their own investors (RLS already does it; this also covers "view as").
  const lps = allLps && !caps.seesAllInvestors ? allLps.filter((l) => l.sales_id === userId) : allLps;
  const sales = caps.seesAllInvestors ? allSales : allSales.filter((m) => m.id === userId);
  const setLps = (update: (prev: Nda[] | null) => Nda[] | null) => setAllLps(update);

  // Deep link: the Add LP flow redirects to ?tab=track (the investors page). The old
  // ?tab=tracker links land on the overview: the tracker is in the Workspace now.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab !== "track") return;
    const track = trackRef.current;
    if (track) track.scrollLeft = track.clientWidth;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off sync with the URL on mount
    setPage(1);
    pageRef.current = 1;
    setSettledPage(1);
  }, []);

  // Re-clip the inactive pages only once the swipe has settled (no scroll events
  // for 150 ms and no finger down): changing their height mid-gesture makes iOS
  // Safari abandon the scroll snap, leaving the track stuck between two pages.
  const scheduleSettle = useCallback(() => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (!touching.current) setSettledPage(pageRef.current);
    }, 150);
  }, []);

  const onScroll = useCallback(() => {
    scheduleSettle();
    if (raf.current !== null) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = null;
      const track = trackRef.current;
      if (!track || !track.clientWidth) return;
      const next = Math.round(track.scrollLeft / track.clientWidth);
      if (next === pageRef.current) return;
      pageRef.current = next;
      setPage(next);
      // Coming back to the overview: refresh the LP/NDA counts.
      if (next === 0) loadLps();
    });
  }, [loadLps, scheduleSettle]);

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      if (settle.current !== null) window.clearTimeout(settle.current);
    },
    []
  );

  function goTo(i: number) {
    if (isDesktop) {
      pageRef.current = i;
      setPage(i);
      setSettledPage(i);
      if (i === 0) loadLps();
      return;
    }
    const track = trackRef.current;
    track?.scrollTo({ left: i * track.clientWidth, behavior: "smooth" });
  }

  function open(key: Exclude<SheetKey, null>) {
    if (key === "standing" || key === "nda") loadLps();
    setEditing(false);
    setSheet(key);
  }

  // Shared documents plus the current round's.
  // The overview counts the client documents only: the internal Case Review lives in Details.
  const activeAll = activeDocuments(documents, rounds);
  const activeDocs = activeAll.filter((d) => d.type !== "Case Review");
  const done = activeDocs.filter((d) => isDocumentReady(d, activeAll)).length;
  const unreviewedCount = documents.filter((d) => d.type !== "Case Review" && isUnreviewed(d)).length;
  const subline = [caseData.sector, caseData.sponsor && `Sponsor: ${caseData.sponsor}`]
    .filter(Boolean)
    .join(" · ");
  const canSendNda = caps.canEditContent || isSales;

  // ---- Building blocks -------------------------------------------------------

  const header = (
    <div className="flex flex-col items-center text-center">
      <CaseLogo
        project={caseData}
        className="h-28 w-28 rounded-[1.75rem] shadow-xl"
        monogramClassName="text-4xl"
      />
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">{caseData.name}</h1>
      {subline && <p className="mt-1 text-sm text-slate-500">{subline}</p>}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <StageBadge stage={caseData.stage} />
        {caseData.website_url && (
          <a
            href={websiteHref(caseData.website_url)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full bg-white/60 px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-white"
          >
            {websiteLabel(caseData.website_url)}
            <span aria-hidden>↗</span>
          </a>
        )}
        <WorkspaceLink caseData={caseData} />
      </div>
    </div>
  );

  const documentsSubtitle = (
    <>
      {done}/{activeDocs.length} ready
      {unreviewedCount > 0 && caps.seesInternalDocs && (
        <span className="font-medium text-red-600"> · {unreviewedCount} unreviewed</span>
      )}
    </>
  );

  const documentListProps = {
    caseId: caseData.id,
    documents,
    rounds,
    editable: caps.canEditContent,
    showReviews: caps.seesInternalDocs,
    caseName: caseData.name,
    folderUrl: caseData.onedrive_url,
    introEmail: {
      subject: caseData.intro_email_subject,
      text: caseData.intro_email_text,
      html: caseData.intro_email_html,
    },
    onUpdate: onUpdateDocument,
    onAssigned: onReload,
  };

  const documentList = <DocumentList {...documentListProps} />;

  // The internal Case Review, in Details (never for sales).
  const caseReview = caps.seesInternalDocs && (
    <div className={CARD}>
      <DocumentList {...documentListProps} only="internal" />
    </div>
  );

  const standingDetail = (
    <StandingDetail
      caseData={caseData}
      rounds={rounds}
      sales={sales}
      lps={lps}
      showMoney={caps.seesMoney}
      showUnassigned={caps.seesAllInvestors}
    />
  );

  const ndaPanel = (
    <SendNdaPanel
      caseData={caseData}
      lps={lps}
      canManage={canSendNda}
      onLpUpdated={(id, patch) =>
        setLps((prev) => (prev ? prev.map((l) => (l.id === id ? { ...l, ...patch } : l)) : prev))
      }
    />
  );

  const actionTiles = (
    <>
      {canSendNda && (
        <Tile onClick={() => open("nda")} title="Send NDA" subtitle="Create an LP or pick an existing one" />
      )}
    </>
  );

  const dropTile = !isSales && (
    <DropTile onClick={() => open("add")} label="Drop files or a note for review" />
  );

  const information = (
    <div className={CARD}>
      {editing && caps.canEditContent ? (
        <CaseEditForm
          caseData={caseData}
          rounds={rounds}
          onRoundsChanged={onReload}
          onSaved={() => {
            setEditing(false);
            onReload();
          }}
          onCancel={() => setEditing(false)}
          onDeleted={onDeleted}
        />
      ) : (
        <InfoView
          caseData={caseData}
          rounds={rounds}
          showMoney={caps.seesMoney}
          showInternal={caps.canEditContent}
          canEdit={caps.canEditContent}
          onEdit={() => setEditing(true)}
        />
      )}
    </div>
  );

  const investors = (
    <div className={`overflow-x-auto ${CARD}`}>
      <CaseTrack caseData={caseData} />
    </div>
  );

  const toReview = caps.seesInbox && (
    <div className={CARD}>
      <InboxReview caseData={caseData} refreshKey={inboxKey} />
    </div>
  );

  const brandKit = (
    <div className={CARD}>
      <BrandKit caseData={caseData} isAdmin={caps.canEditContent} onSaved={onReload} />
    </div>
  );

  // ---- Pages -----------------------------------------------------------------

  const overviewMobile = (
    <div className="mx-auto max-w-md space-y-4">
      {header}
      <Tile onClick={() => open("standing")} title="Where do we stand?">
        <StandingTile caseData={caseData} rounds={rounds} lps={lps} showMoney={caps.seesMoney} />
      </Tile>
      <Tile onClick={() => open("documents")} title="Documents" subtitle={documentsSubtitle} />
      {actionTiles}
      <p className="pt-2 text-center text-xs text-slate-400">
        Swipe left for {isSales ? "your investors" : "details"} →
      </p>
    </div>
  );

  const overviewDesktop = (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-start gap-6">
      <div className="space-y-4">
        <div className="glass rounded-[1.75rem] p-6">{header}</div>
        <div className={CARD}>
          <h2 className="mb-4 text-lg font-semibold tracking-tight">Where do we stand?</h2>
          {standingDetail}
        </div>
      </div>
      <div className="space-y-4">
        <div className={CARD}>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Documents</h2>
            <span className="text-sm text-slate-500">{documentsSubtitle}</span>
          </div>
          {documentList}
        </div>
        {actionTiles}
      </div>
    </div>
  );

  const secondPage = isSales ? (
    <div className="mx-auto max-w-5xl space-y-4">
      <SectionTitle first>Your investors</SectionTitle>
      {investors}
    </div>
  ) : isDesktop ? (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="space-y-3">
          <SectionTitle first>Information</SectionTitle>
          {information}
        </div>
        <div className="space-y-3">
          <SectionTitle first>Brand Kit</SectionTitle>
          {brandKit}
        </div>
      </div>
      <SectionTitle>Investors</SectionTitle>
      {investors}
      {caseReview && (
        <>
          <SectionTitle>Case review</SectionTitle>
          {caseReview}
        </>
      )}
      {dropTile}
      {toReview && (
        <>
          <SectionTitle>To review</SectionTitle>
          {toReview}
        </>
      )}
    </div>
  ) : (
    <div className="mx-auto max-w-3xl space-y-4">
      <SectionTitle first>Information</SectionTitle>
      {information}
      <SectionTitle>Investors</SectionTitle>
      {investors}
      {caseReview && (
        <>
          <SectionTitle>Case review</SectionTitle>
          {caseReview}
        </>
      )}
      {dropTile}
      {toReview && (
        <>
          <SectionTitle>To review</SectionTitle>
          {toReview}
        </>
      )}
      <SectionTitle>Brand Kit</SectionTitle>
      {brandKit}
    </div>
  );

  const switcher = (
    <div className="mb-5 flex justify-center">
      <div className="glass flex rounded-full p-1 text-sm" role="tablist">
        {pages.map((label, i) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={page === i}
            onClick={() => goTo(i)}
            className={`rounded-full px-5 py-1.5 font-medium transition-colors ${
              page === i ? "bg-slate-900 text-white" : "text-slate-600"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="text-slate-900">
      {switcher}

      {isDesktop ? (
        <div className="px-8">{page === 0 ? overviewDesktop : secondPage}</div>
      ) : (
        <div
          ref={trackRef}
          onScroll={onScroll}
          onTouchStart={() => {
            touching.current = true;
          }}
          onTouchEnd={() => {
            touching.current = false;
            scheduleSettle();
          }}
          onTouchCancel={() => {
            touching.current = false;
            scheduleSettle();
          }}
          className="no-scrollbar flex snap-x snap-mandatory items-start overflow-x-auto"
        >
          <section className={`w-full shrink-0 snap-center snap-always px-5 ${INACTIVE_CLIP(settledPage !== 0)}`}>
            {overviewMobile}
          </section>
          <section className={`w-full shrink-0 snap-center snap-always px-5 ${INACTIVE_CLIP(settledPage !== 1)}`}>
            {secondPage}
          </section>
        </div>
      )}

      <Sheet open={sheet === "standing"} onClose={() => setSheet(null)} title="Where do we stand?">
        {standingDetail}
      </Sheet>

      <Sheet open={sheet === "documents"} onClose={() => setSheet(null)} title="Documents">
        {documentList}
      </Sheet>

      <Sheet open={sheet === "nda"} onClose={() => setSheet(null)} title="Send NDA">
        {ndaPanel}
      </Sheet>

      <Sheet open={sheet === "add"} onClose={() => setSheet(null)} title="Drop files or a note for review">
        <AddInfoPanel
          caseData={caseData}
          onSubmitted={() => setInboxKey((k) => k + 1)}
          onClose={() => setSheet(null)}
        />
      </Sheet>
    </div>
  );
}

function SectionTitle({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return (
    <h2 className={`text-center text-2xl font-semibold tracking-tight lg:text-left lg:text-xl ${first ? "" : "pt-2"}`}>
      {children}
    </h2>
  );
}

function websiteHref(url: string): string {
  const u = url.trim();
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

function websiteLabel(url: string): string {
  try {
    return new URL(websiteHref(url)).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The "drop files or a note" entry point: a round plus badge and one line of text. */
function DropTile({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="glass group flex w-full items-center gap-4 rounded-[1.75rem] p-4 text-left shadow-[0_20px_50px_-25px_rgba(15,23,42,0.35)] transition-colors hover:bg-white/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
    >
      <span
        aria-hidden
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white shadow-[0_10px_20px_-8px_rgba(15,23,42,0.6)] transition-transform group-hover:scale-105"
      >
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </span>
      <span className="text-base font-semibold tracking-tight">{label}</span>
    </button>
  );
}

function Tile({
  title,
  subtitle,
  onClick,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="glass block w-full rounded-[1.75rem] p-5 text-left shadow-[0_20px_50px_-25px_rgba(15,23,42,0.35)] transition-colors hover:bg-white/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-semibold tracking-tight">{title}</div>
          {subtitle && <div className="mt-0.5 truncate text-sm text-slate-500">{subtitle}</div>}
        </div>
        <span aria-hidden className="text-xl text-slate-400">
          ›
        </span>
      </div>
      {children}
    </button>
  );
}

function InfoView({
  caseData,
  rounds,
  showMoney,
  showInternal,
  canEdit,
  onEdit,
}: {
  caseData: Case;
  rounds: CaseRound[];
  showMoney: boolean;
  /** OneDrive folder and notes: for those who work on the deal's content. */
  showInternal: boolean;
  canEdit: boolean;
  onEdit: () => void;
}) {
  return (
    <div className="space-y-5 text-sm">
      <dl className="space-y-3">
        <Row label="Sponsor" value={caseData.sponsor ?? "—"} />
        <Row label="Sector" value={caseData.sector ?? "—"} />
        {showMoney &&
          rounds.map((r) => (
            <div key={r.id} className="space-y-3">
              {rounds.length > 1 && (
                <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {r.name}
                  {r.status === "closed" ? " · closed" : ""}
                </p>
              )}
              <Row label="Target" value={formatAmount(r.amount_target, r.currency)} />
              <Row label="Remaining" value={formatAmount(r.amount_remaining, r.currency)} />
              <Row label="Deadline" value={formatDate(r.deadline)} />
            </div>
          ))}
      </dl>

      {showInternal && caseData.onedrive_url && (
        <a href={caseData.onedrive_url} target="_blank" rel="noreferrer" className="inline-block text-blue-600 underline">
          OneDrive folder ↗
        </a>
      )}

      {showInternal && caseData.notes && <p className="whitespace-pre-wrap text-slate-600">{caseData.notes}</p>}

      {canEdit && (
        <button
          onClick={onEdit}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
        >
          Edit deal
        </button>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900">{value}</dd>
    </div>
  );
}
