"use client";

import { useState } from "react";
import CaseLogo from "@/components/CaseLogo";
import { prepareSandboxHtml } from "@/lib/meetings";
import type { Case } from "@/lib/supabase";

const BAR = 56; // px the presentations keep free at the bottom

type Deal = Pick<Case, "id" | "name" | "logo_url" | "brand_colors"> & { pitch: string | null };

/** The public view of a share link: the deals, and each one's presentation in a sandbox. */
export default function SharedPresentations({
  token,
  preparedFor,
  expiresAt,
  deals,
}: {
  token: string;
  preparedFor: string;
  expiresAt: string;
  deals: Deal[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [html, setHtml] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function show(id: string) {
    setOpen(id);
    setError(null);
    if (html[id]) return;
    try {
      const res = await fetch(`/api/share/${token}/${id}`, { cache: "no-store" });
      const body = (await res.json()) as { html?: string; error?: string };
      if (!res.ok || !body.html) throw new Error(body.error);
      setHtml((h) => ({ ...h, [id]: body.html! }));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not load the presentation.");
    }
  }

  const until = new Date(expiresAt).toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Luxembourg",
  });

  if (open) {
    return (
      <div className="fixed inset-0 bg-slate-950 text-white">
        <div className="absolute inset-x-0 top-0" style={{ bottom: BAR }}>
          {html[open] ? (
            <iframe
              title={deals.find((d) => d.id === open)?.name ?? "Presentation"}
              sandbox="allow-scripts"
              srcDoc={prepareSandboxHtml(html[open])}
              className="h-full w-full border-0 bg-white"
            />
          ) : (
            <p className="flex h-full items-center justify-center text-sm text-slate-400">{error ?? "Loading…"}</p>
          )}
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 border-t border-white/10 px-4" style={{ height: BAR }}>
          <button
            type="button"
            onClick={() => setOpen(null)}
            className="rounded-full bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20"
          >
            ← All opportunities
          </button>
          <span className="truncate text-sm text-slate-300">{deals.find((d) => d.id === open)?.name}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-6 py-10 text-white">
      <p className="text-xs uppercase tracking-[0.3em] text-slate-400">Prepared for</p>
      <h1 className="mt-2 text-center text-3xl font-semibold tracking-tight">{preparedFor}</h1>
      <ul className="mt-10 grid w-full max-w-4xl gap-5 sm:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))]">
        {deals.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => show(d.id)}
              className="flex h-full w-full flex-col items-start gap-4 rounded-[1.75rem] border border-white/10 bg-white/[0.06] p-6 text-left hover:bg-white/10"
            >
              <CaseLogo project={d as unknown as Case} className="h-16 w-16 rounded-2xl shadow-lg" monogramClassName="text-2xl" />
              <span>
                <span className="block text-xl font-semibold tracking-tight">{d.name}</span>
                <span className="mt-1 block text-sm text-slate-300">{d.pitch}</span>
              </span>
              <span className="mt-auto text-xs text-slate-400">Tap to open</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-10 text-center text-xs text-slate-500">
        Confidential, for your information only. Terms are indicative and not an offer. Available until {until} (Luxembourg time).
      </p>
    </div>
  );
}
