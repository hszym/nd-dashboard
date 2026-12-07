"use client";

import type { Case } from "@/lib/supabase";
import { useViewer } from "@/lib/viewer";

/**
 * Link to the deal's internal Workspace (a Claude artifact). Shown to the deal team only:
 * hidden from sales here, and the artifact itself is shared with the deal-team group only.
 * Internal tier: never reuse this link in anything that goes to investors.
 */
export default function WorkspaceLink({
  caseData,
  variant = "pill",
}: {
  caseData: Pick<Case, "name" | "workspace_url">;
  variant?: "pill" | "icon";
}) {
  const { caps } = useViewer();
  if (!caps.seesWorkspace || !caseData.workspace_url) return null;

  const common = {
    href: caseData.workspace_url,
    target: "_blank",
    rel: "noopener noreferrer",
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
  };

  if (variant === "icon") {
    return (
      <a
        {...common}
        aria-label={`Open the ${caseData.name} Workspace`}
        title="Open Workspace"
        className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-white shadow-[0_6px_14px_-6px_rgba(15,23,42,0.6)] transition-transform hover:scale-105"
      >
        <WorkspaceIcon className="h-4 w-4" />
      </a>
    );
  }

  return (
    <a
      {...common}
      className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-700"
    >
      <WorkspaceIcon className="h-3.5 w-3.5" />
      Open Workspace
      <span aria-hidden>↗</span>
    </a>
  );
}

function WorkspaceIcon({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </svg>
  );
}
