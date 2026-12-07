"use client";

import { createContext, useContext } from "react";
import { Capabilities, capabilities } from "@/lib/auth";
import type { Viewer } from "@/lib/viewer-shared";

export type ViewerInfo = Viewer & { caps: Capabilities };

const ViewerContext = createContext<ViewerInfo | null>(null);

/** Set once by the (app) layout from the server, so pages know the role on first paint. */
export function ViewerProvider({ viewer, children }: { viewer: Viewer; children: React.ReactNode }) {
  return (
    <ViewerContext.Provider value={{ ...viewer, caps: capabilities(viewer.role) }}>
      {children}
    </ViewerContext.Provider>
  );
}

/**
 * Who is looking: `role`/`caps` are what the UI renders for (the previewed role while
 * viewing as someone else); `realRole` is what the database enforces.
 */
export function useViewer(): ViewerInfo {
  const v = useContext(ViewerContext);
  if (!v) throw new Error("useViewer must be used inside the (app) layout");
  return v;
}
