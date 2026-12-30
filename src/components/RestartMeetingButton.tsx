"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { clearMeetingState } from "@/lib/meetings";

/** Puts a held meeting back to "planned" so it can be presented again. Recorded interest and notes stay. */
export default function RestartMeetingButton({
  meetingId,
  onRestarted,
}: {
  meetingId: string;
  onRestarted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function restart() {
    setBusy(true);
    setError(null);
    const { error: err, count } = await supabase
      .from("meetings")
      .update({ status: "planned", held_at: null, updated_at: new Date().toISOString() }, { count: "exact" })
      .eq("id", meetingId);
    setBusy(false);
    if (err || !count) return setError(err?.message ?? "You can't restart this meeting.");
    // This device still remembers "End meeting"; without this it would close again at once.
    clearMeetingState(meetingId);
    onRestarted();
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={restart}
      className="rounded-full px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white/70 disabled:opacity-50"
    >
      {error ?? (busy ? "Restarting…" : "Restart")}
    </button>
  );
}
