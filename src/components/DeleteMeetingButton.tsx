"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { clearMeetingState } from "@/lib/meetings";

/** Deletes a meeting and its recorded interest / follow-ups, after a second confirming tap. */
export default function DeleteMeetingButton({
  meetingId,
  prospect,
  onDeleted,
  className = "",
}: {
  meetingId: string;
  prospect: string;
  onDeleted: () => void;
  className?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const { error: err, count } = await supabase
      .from("meetings")
      .delete({ count: "exact" })
      .eq("id", meetingId);
    setBusy(false);
    if (err || !count) {
      setError(err?.message ?? "You can't delete this meeting.");
      setConfirming(false);
      return;
    }
    clearMeetingState(meetingId);
    onDeleted();
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={`rounded-full px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-500/10 ${className}`}
      >
        {error ?? "Delete"}
      </button>
    );
  }
  return (
    <span className={`inline-flex items-center gap-2 text-xs ${className}`}>
      <span className="text-slate-600">Delete “{prospect}” and its follow-ups?</span>
      <button
        type="button"
        disabled={busy}
        onClick={remove}
        className="rounded-full bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"
      >
        {busy ? "Deleting…" : "Yes, delete"}
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        className="rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-white/70"
      >
        Cancel
      </button>
    </span>
  );
}
