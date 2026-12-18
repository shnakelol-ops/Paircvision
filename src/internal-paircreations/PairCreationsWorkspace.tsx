// PáircCreations workspace (internal): Creation Studio (the Montage Maker) and Match Clipper as two
// tabs under one header. Both pages stay mounted once opened, so switching
// never loses a project, a picked match video, marks or an export result.
// Inactive pages are hidden and made inert; their <video>s are paused and the
// Maker's music preview stops. Tabs lock while a render/export is running.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import MontageMakerScreen from "../internal-montage-maker/MontageMakerScreen";
import { WorkspaceContext, type WorkspaceInfo } from "./workspace-context";
import { WORKSPACE_PATHS, tabForPath, type WorkspaceTab } from "./workspace-routes";

const LazyClipper = lazy(() => import("../internal-match-clipper/MatchClipperScreen"));

const TABS: { id: WorkspaceTab; label: string }[] = [
  { id: "maker", label: "Creation Studio" },
  { id: "clipper", label: "Match Clipper" },
];

function currentTab(): WorkspaceTab {
  return tabForPath(typeof window === "undefined" ? "" : window.location.pathname);
}

function pausePlayback(root: HTMLElement | null) {
  root?.querySelectorAll("video, audio").forEach((m) => (m as HTMLMediaElement).pause());
}

export default function PairCreationsWorkspace({
  Maker = MontageMakerScreen,
  Clipper = LazyClipper,
}: { Maker?: ComponentType; Clipper?: ComponentType } = {}) {
  const [tab, setTab] = useState<WorkspaceTab>(currentTab);
  const [visited, setVisited] = useState<Record<WorkspaceTab, boolean>>(() => ({ maker: true, clipper: currentTab() === "clipper" }));
  const [busyBy, setBusyBy] = useState<Record<WorkspaceTab, boolean>>({ maker: false, clipper: false });
  const refs = useRef<Record<WorkspaceTab, HTMLDivElement | null>>({ maker: null, clipper: null });
  const scroll = useRef<Record<WorkspaceTab, number>>({ maker: 0, clipper: 0 });
  const locked = busyBy.maker || busyBy.clipper;

  const show = useCallback((next: WorkspaceTab) => {
    setTab((prev) => {
      if (prev === next) return prev;
      scroll.current[prev] = window.scrollY;
      return next;
    });
    setVisited((v) => (v[next] ? v : { ...v, [next]: true }));
  }, []);

  // Back / Forward between tabs.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const lockedRef = useRef(false);
  lockedRef.current = locked;
  useEffect(() => {
    const onPop = () => {
      // While an MP4 is being made, Back must not move away from the working tab.
      if (lockedRef.current && currentTab() !== tabRef.current) {
        window.history.pushState(null, "", WORKSPACE_PATHS[tabRef.current]);
        return;
      }
      show(currentTab());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [show]);

  // After a tab becomes active: restore its scroll, pause the other tab's media.
  useEffect(() => {
    const other: WorkspaceTab = tab === "maker" ? "clipper" : "maker";
    pausePlayback(refs.current[other]);
    window.scrollTo?.(0, scroll.current[tab]);
  }, [tab]);

  const choose = (next: WorkspaceTab) => {
    if (locked || next === tab) return;
    window.history.pushState(null, "", WORKSPACE_PATHS[next]);
    show(next);
  };

  // A render/export can't be stopped by leaving; warn if the page itself is closed.
  useEffect(() => {
    if (!locked) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  const infos = useMemo(() => {
    const make = (id: WorkspaceTab): WorkspaceInfo => ({
      embedded: true,
      active: tab === id,
      reportBusy: (b) => setBusyBy((prev) => (prev[id] === b ? prev : { ...prev, [id]: b })),
    });
    return { maker: make("maker"), clipper: make("clipper") };
  }, [tab]);

  const pane = (id: WorkspaceTab, Page: ComponentType) => {
    if (!visited[id]) return null;
    const on = tab === id;
    return (
      <div
        key={id}
        ref={(el) => { refs.current[id] = el; }}
        id={`pcw-panel-${id}`}
        role="tabpanel"
        aria-labelledby={`pcw-tab-${id}`}
        className={`pcw-pane${on ? " pcw-on" : ""}`}
        hidden={!on}
        aria-hidden={!on}
        inert={!on}
        data-testid={`pcw-pane-${id}`}
      >
        <WorkspaceContext.Provider value={infos[id]}>
          <Suspense fallback={<p className="pcw-loading" role="status">Loading…</p>}>
            <Page />
          </Suspense>
        </WorkspaceContext.Provider>
      </div>
    );
  };

  return (
    <div className="pcw-root" data-testid="pcw-root">
      <style>{CSS}</style>
      <header className="pcw-header">
        <div className="pcw-bar">
          <a
            href="/internal"
            className="pcw-back"
            aria-disabled={locked ? true : undefined}
            onClick={(e) => { if (locked) e.preventDefault(); }}
          >
            ← Internal
          </a>
          <h1 className="pcw-title">PáircCreations</h1>
        </div>
        <div className="pcw-tabs" role="tablist" aria-label="PáircCreations">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`pcw-tab-${t.id}`}
              aria-controls={`pcw-panel-${t.id}`}
              aria-selected={tab === t.id}
              aria-disabled={locked && tab !== t.id ? true : undefined}
              className={`pcw-tab${tab === t.id ? " pcw-tab-on" : ""}`}
              onClick={() => choose(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {locked && <p className="pcw-lock" role="status" data-testid="pcw-lock">Making an MP4 — tabs and Internal unlock when it finishes.</p>}
      </header>
      <div className="pcw-stage">
        {pane("maker", Maker)}
        {pane("clipper", Clipper)}
      </div>
    </div>
  );
}

const CSS = `
.pcw-root { min-height: 100vh; background: #06150F; color: #F1F7F0; font-family: system-ui, sans-serif; }
.pcw-header { position: sticky; top: 0; z-index: 20; background: #06150F; border-bottom: 1px solid #275C3B; padding: 2px 14px 6px; max-width: 720px; margin: 0 auto; display: grid; gap: 2px; }
.pcw-bar { display: flex; align-items: center; gap: 12px; }
.pcw-back { color: #8FA099; text-decoration: none; font-size: 14px; min-height: 40px; display: inline-flex; align-items: center; padding-right: 8px; }
.pcw-back[aria-disabled="true"] { opacity: 0.4; }
.pcw-title { margin: 0; font-size: 18px; font-weight: 800; }
.pcw-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border: 1px solid #275C3B; border-radius: 12px; background: rgba(3,16,11,0.6); }
.pcw-tab { min-height: 44px; border-radius: 9px; border: 0; background: transparent; color: #8FA099; font: inherit; font-size: 15px; font-weight: 750; cursor: pointer; }
.pcw-tab-on { background: #7CFF72; color: #03100B; }
.pcw-tab[aria-disabled="true"] { opacity: 0.4; cursor: default; }
.pcw-lock { margin: 0; font-size: 13px; color: #fbbf24; }
.pcw-loading { padding: 16px 14px; color: #8FA099; }
.pcw-stage { position: relative; overflow-x: clip; }
.pcw-pane[hidden] { display: none; }
.pcw-on { animation: pcw-slide 180ms ease-out; }
@keyframes pcw-slide { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .pcw-on { animation: none; } }
`;
