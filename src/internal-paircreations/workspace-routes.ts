// Which tab each existing URL opens. Every old direct URL keeps working.
export type WorkspaceTab = "maker" | "clipper";

export const WORKSPACE_PATHS: Record<WorkspaceTab, string> = {
  maker: "/internal/montage-maker",
  clipper: "/internal/match-clipper",
};

export function tabForPath(pathname: string): WorkspaceTab {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return p === WORKSPACE_PATHS.clipper ? "clipper" : "maker";
}
