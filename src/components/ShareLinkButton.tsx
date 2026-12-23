"use client";

import { useState } from "react";
import { createShareLink, shareExpiry, type ShareLink } from "@/lib/meetings";

/** "Get a public link" for a meeting's presentations: creates it, copies it and shows it. */
export default function ShareLinkButton({ meetingId, caseIds }: { meetingId: string; caseIds: string[] }) {
  const [link, setLink] = useState<ShareLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const made = await createShareLink(meetingId, caseIds);
      setLink(made);
      await copy(made.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the link.");
    }
    setBusy(false);
  }

  return (
    <div className="mt-3 text-sm">
      <button
        type="button"
        disabled={busy || caseIds.length === 0}
        onClick={create}
        className="text-xs font-medium text-slate-800 underline disabled:opacity-40"
      >
        {busy ? "Creating…" : "Get a public link to the presentations (48 h)"}
      </button>
      {link && (
        <div className="mt-2 max-w-xl space-y-1">
          <div className="flex items-center gap-2">
            <input
              readOnly
              aria-label="Public link"
              value={link.url}
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
            <button type="button" onClick={() => copy(link.url)} className="text-xs font-medium text-slate-800">
              {copied ? "Copied ✓" : "Copy"}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Anyone with it can view {link.count} presentation{link.count === 1 ? "" : "s"} until {shareExpiry(link.expiresAt)}.
            {link.skipped > 0 && ` ${link.skipped} without an approved presentation left out.`}
          </p>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}
