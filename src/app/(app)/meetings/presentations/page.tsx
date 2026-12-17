"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PRESENTATION_MAX_BYTES, loadPresentationHtml, prepareSandboxHtml } from "@/lib/meetings";
import { asCase, useDeals, type DealLite } from "@/lib/use-deals";
import { useViewer } from "@/lib/viewer";
import { formatDate } from "@/lib/utils";
import CaseLogo from "@/components/CaseLogo";

/** Every deal's meeting presentation: its status, and (for the deal team) upload and preview. */
export default function PresentationsPage() {
  const { caps } = useViewer();
  const router = useRouter();
  const { deals, presentations, error, reload } = useDeals();
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ deal: DealLite; html: string } | null>(null);

  const allowed = caps.canEditContent || caps.seesAllInvestors;
  useEffect(() => {
    if (!allowed) router.replace("/meetings");
  }, [allowed, router]);
  if (!allowed) return null;

  async function upload(deal: DealLite, file: File) {
    setBusy(deal.id);
    setResults((r) => ({ ...r, [deal.id]: "" }));
    try {
      if (file.size > PRESENTATION_MAX_BYTES) throw new Error("The file is larger than 15 MB.");
      const u = await fetch("/api/presentations/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: deal.slug }),
      });
      const ub = await u.json();
      if (!u.ok) throw new Error(ub.error ?? "Could not start the upload.");
      const put = await fetch(ub.signedUrl, { method: "PUT", headers: { "Content-Type": "text/html" }, body: file });
      if (!put.ok) throw new Error("The upload failed.");
      const reg = await fetch("/api/presentations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: deal.slug, path: ub.path }),
      });
      const rb = await reg.json();
      if (!reg.ok) throw new Error(rb.error ?? "The file was not accepted.");
      setResults((r) => ({ ...r, [deal.id]: rb.status === "approved" ? "Uploaded and approved." : "Uploaded as a draft." }));
      await reload();
    } catch (e) {
      setResults((r) => ({ ...r, [deal.id]: e instanceof Error ? e.message : "Failed." }));
    } finally {
      setBusy(null);
    }
  }

  async function openPreview(deal: DealLite) {
    const r = await loadPresentationHtml(deal.id, presentations[deal.id]?.version ?? null);
    if (r) setPreview({ deal, html: r.html });
    else setResults((s) => ({ ...s, [deal.id]: "Could not load the preview." }));
  }

  return (
    <div>
      <Link href="/meetings" className="text-sm text-slate-500 hover:text-slate-800">
        ← Meetings
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Presentations</h1>
      <p className="mt-1 text-sm text-slate-500">
        One tailor-made presentation per deal (<code>documents/meeting.html</code> in the deal folder). Only approved ones
        can be shown in a meeting.
      </p>
      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
      {!deals && !error && <p className="py-16 text-center text-sm text-slate-500">Loading…</p>}

      <ul className="mt-6 space-y-3">
        {(deals ?? []).map((d) => {
          const p = presentations[d.id];
          return (
            <li key={d.id} className="glass rounded-[1.5rem] p-4">
              <div className="flex flex-wrap items-center gap-4">
                <CaseLogo project={asCase(d)} className="h-12 w-12 shrink-0 rounded-xl shadow" monogramClassName="text-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{d.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {p
                      ? p.status === "approved"
                        ? `Approved by ${p.approved_by} on ${formatDate(p.approved_on)} · v${p.version} · ${(p.size_bytes / 1048576).toFixed(1)} MB`
                        : `Draft · v${p.version} · ${(p.size_bytes / 1048576).toFixed(1)} MB`
                      : "No presentation yet"}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    p?.status === "approved"
                      ? "bg-emerald-100 text-emerald-800"
                      : p
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-900/10 text-slate-600"
                  }`}
                >
                  {p?.status === "approved" ? "Approved" : p ? "Draft" : "To come"}
                </span>
                {caps.canEditContent && (
                  <div className="flex items-center gap-2">
                    {p && (
                      <button
                        type="button"
                        onClick={() => openPreview(d)}
                        className="rounded-full bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-white"
                      >
                        Preview
                      </button>
                    )}
                    <label
                      className={`cursor-pointer rounded-full bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 ${
                        busy === d.id ? "pointer-events-none opacity-50" : ""
                      }`}
                    >
                      {busy === d.id ? "Uploading…" : p ? "Replace" : "Upload"}
                      <input
                        type="file"
                        accept=".html,text/html"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) void upload(d, f);
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
              {results[d.id] && <p className="mt-2 text-xs text-slate-600">{results[d.id]}</p>}
              {p && p.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 rounded-xl bg-amber-50 py-2 pl-7 pr-3 text-xs text-amber-900">
                  {p.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {preview && (
        <div className="fixed inset-0 z-50 flex flex-col bg-slate-950">
          <div className="flex h-14 shrink-0 items-center justify-between px-4 text-white">
            <span className="text-sm font-medium">{preview.deal.name} · preview</span>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20"
            >
              Close
            </button>
          </div>
          <iframe
            title={`${preview.deal.name} preview`}
            sandbox="allow-scripts"
            srcDoc={prepareSandboxHtml(preview.html)}
            className="min-h-0 w-full flex-1 border-0 bg-white"
          />
        </div>
      )}
    </div>
  );
}
