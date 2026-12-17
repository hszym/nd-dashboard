"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase, type Case } from "@/lib/supabase";
import type { CasePresentation } from "@/lib/meetings";

export type DealLite = Pick<Case, "id" | "slug" | "name" | "sector" | "stage" | "logo_url" | "brand_colors">;
export type PresentationInfo = Omit<CasePresentation, "html_path">;

/** The file's own place for a deal's logo tile (CaseLogo wants a full Case; it only reads these fields). */
export const asCase = (d: DealLite) => d as unknown as Case;

/** Every deal with its presentation, if any. A salesperson only receives approved ones (RLS). */
export function useDeals() {
  const [deals, setDeals] = useState<DealLite[] | null>(null);
  const [presentations, setPresentations] = useState<Record<string, PresentationInfo>>({});
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from("cases").select("id, slug, name, sector, stage, logo_url, brand_colors").order("name"),
      supabase
        .from("case_presentations")
        .select("case_id, title, pitch, status, approved_by, approved_on, version, size_bytes, warnings, updated_at"),
    ]);
    if (c.error) {
      setError(c.error.message);
      return;
    }
    setDeals((c.data as DealLite[]) ?? []);
    setPresentations(
      Object.fromEntries(((p.data as PresentationInfo[]) ?? []).map((x) => [x.case_id, x]))
    );
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    reload();
  }, [reload]);

  return { deals, presentations, error, reload };
}
