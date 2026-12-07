"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setViewAs } from "@/app/actions/view-as";
import { ROLES, roleAtOrBelow } from "@/lib/auth";
import { useViewer } from "@/lib/viewer";
import { TeamMember, loadSales } from "@/lib/tasks";

/**
 * "View as": preview the dashboard as another role (never above one's own). A salesperson
 * preview picks whose investors to show. Only for roles that may preview.
 */
export default function ViewAsPicker({ className = "" }: { className?: string }) {
  const { realRole, role, userId, viewingAs, realUserId } = useViewer();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sales, setSales] = useState<TeamMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The real role decides (caps follow the previewed role, which may be lower).
  const allowed = ["admin", "management", "support"].includes(realRole);

  useEffect(() => {
    if (allowed) loadSales().then(setSales);
  }, [allowed]);

  if (!allowed) return null;

  const current = !viewingAs ? "" : role === "sales" ? `sales:${userId}` : role;
  const options = ROLES.filter((r) => r.value !== realRole && r.value !== "sales" && roleAtOrBelow(realRole, r.value));

  function pick(value: string) {
    setError(null);
    start(async () => {
      const res = await setViewAs(value || null);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block px-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">
        View as
      </span>
      <select
        value={current}
        disabled={pending}
        onChange={(e) => pick(e.target.value)}
        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-800 disabled:opacity-50"
      >
        <option value="">Myself</option>
        {options.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
        {sales.length > 0 && (
          <optgroup label="Sales">
            {sales
              .filter((m) => m.id !== realUserId)
              .map((m) => (
                <option key={m.id} value={`sales:${m.id}`}>
                  Sales · {m.name}
                </option>
              ))}
          </optgroup>
        )}
        {sales.length === 0 && <option value={`sales:${realUserId}`}>Sales (nobody marked “Can sell”)</option>}
      </select>
      {error && <span className="mt-1 block px-2 text-xs text-red-600">{error}</span>}
    </label>
  );
}
