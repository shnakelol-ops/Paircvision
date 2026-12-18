// What a page needs to know when it is shown inside the PáircCreations
// workspace. Outside the workspace (a test, or any direct mount) there is no
// provider, so every page behaves exactly as it did before.
import { createContext, useContext, useEffect } from "react";

export interface WorkspaceInfo {
  /** The workspace draws the page title and Back link; the page should not. */
  embedded: true;
  /** False while another tab is showing: stop sound, don't start new playback. */
  active: boolean;
  /** Tell the workspace a render/export is running (locks the tab bar). */
  reportBusy(busy: boolean): void;
}

export const WorkspaceContext = createContext<WorkspaceInfo | null>(null);

export function useWorkspace(): WorkspaceInfo | null {
  return useContext(WorkspaceContext);
}

/** Report a page's busy state to the workspace; clears it on unmount. */
export function useReportBusy(busy: boolean): void {
  const ws = useWorkspace();
  const report = ws?.reportBusy;
  useEffect(() => {
    if (!report) return;
    report(busy);
    return () => report(false);
  }, [report, busy]);
}
