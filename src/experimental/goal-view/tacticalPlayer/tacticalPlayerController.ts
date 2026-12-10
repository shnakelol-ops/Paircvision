// Tactical Player — one controller per Slate surface. It owns the sprite layer and
// exposes STABLE lens hooks (the lens reads them once at creation and is retained,
// never recreated, when the appearance changes). All dynamic state is consulted
// inside the hooks, so Classic ↔ Tactical Player is a state flip, not a lens rebuild.
import type { Container } from "pixi.js";
import type { TacticalPadLiteSurface } from "../../../engine/pixi/createTacticalPadLiteSurface";
import type { SlateGoalViewOverlay } from "../slateGoalView";
import { loadSpriteManifest } from "./tacticalPlayerAssets";
import { TacticalPlayerLayer } from "./tacticalPlayerLayer";
import { TACTICAL_PLAYER_NEAR_CROP, TACTICAL_PLAYER_SCALE_MATRIX } from "./tacticalPlayerFraming";
import {
  loadTacticalPlayerPrefs, saveTacticalPlayerPrefs, type TacticalPlayerPrefs,
} from "./tacticalPlayerPrefs";

export type TacticalPlayerStatus = "off" | "loading" | "on" | "unavailable";

export type TacticalPlayerSnapshot = {
  prefs: TacticalPlayerPrefs;
  /** Whether Tactical Player is offered at all (flag + sport/surface eligibility). */
  supported: boolean;
  status: TacticalPlayerStatus;
  /** True when sprites are the requested, working appearance. */
  active: boolean;
  /** Short reason when status === "unavailable". */
  error: string | null;
};

export type TacticalPlayerSurface = Pick<
  TacticalPadLiteSurface,
  "getExperimentalRenderTargets" | "getPlayerViews" | "getBallViews" | "setMovementArrowsVisible" | "getMovementArrowsVisible"
>;

export type TacticalPlayerController = {
  /** Stable hook set to give the Slate Goal View host. */
  readonly overlay: SlateGoalViewOverlay;
  getSnapshot: () => TacticalPlayerSnapshot;
  subscribe: (listener: () => void) => () => void;
  setPrefs: (patch: Partial<TacticalPlayerPrefs>) => void;
  /** Whether Tactical Player may be offered right now (e.g. false for the rugby Slate). */
  setSupported: (supported: boolean) => void;
  destroy: () => void;
};

export function createTacticalPlayerController(
  surface: TacticalPlayerSurface,
  options: { supported: boolean; storage?: Parameters<typeof loadTacticalPlayerPrefs>[0] } = { supported: true },
): TacticalPlayerController {
  let prefs = loadTacticalPlayerPrefs(options.storage);
  let supported = options.supported;
  let layer: TacticalPlayerLayer | null = null;
  let creating = false;
  let failed: string | null = null;
  let destroyed = false;
  let arrowsHidden = false;
  let canvasCleanup: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const wanted = () => supported && prefs.appearance === "tacticalPlayer" && failed === null && !destroyed;
  const status = (): TacticalPlayerStatus => {
    if (failed !== null) return "unavailable";
    if (!wanted()) return "off";
    return layer ? "on" : "loading";
  };
  const build = (): TacticalPlayerSnapshot => ({ prefs, supported, status: status(), active: wanted() && !!layer, error: failed });
  let snapshot = build();
  const emit = () => {
    const next = build();
    if (next.prefs === snapshot.prefs && next.supported === snapshot.supported && next.status === snapshot.status && next.active === snapshot.active && next.error === snapshot.error) return;
    snapshot = next;
    for (const l of [...listeners]) l();
  };

  const setArrows = (hidden: boolean) => {
    if (arrowsHidden === hidden) return;
    arrowsHidden = hidden;
    surface.setMovementArrowsVisible(!hidden);
  };

  const fail = (reason: unknown) => {
    failed = reason instanceof Error ? reason.message : String(reason);
    const l = layer; layer = null;
    canvasCleanup?.(); canvasCleanup = null;
    try { l?.destroy(); } catch { /* already torn down */ }
    setArrows(false);
    emit();
  };

  const ensureLayer = () => {
    if (layer || creating || !wanted()) return;
    const targets = surface.getExperimentalRenderTargets();
    const renderer = targets.app.renderer as { name?: string };
    if (renderer.name !== "webgl") { fail("Tactical Player needs WebGL"); return; }
    creating = true;
    loadSpriteManifest().then((manifest) => {
      creating = false;
      if (destroyed || failed !== null) return;
      const created = new TacticalPlayerLayer(targets.app, {
        getPlayerViews: () => surface.getPlayerViews(),
        getBallViews: () => surface.getBallViews(),
        ballNodeForType: (type) => targets.ballLayer.children.find((c) => targets.getItemTypeForNode(c as Container) === type) as Container | null ?? null,
      }, manifest);
      targets.app.stage.addChild(created.container);
      const canvas = targets.app.canvas as HTMLCanvasElement;
      const onRestored = () => layer?.rebuildAfterContextRestore();
      canvas.addEventListener("webglcontextrestored", onRestored);
      canvasCleanup = () => canvas.removeEventListener("webglcontextrestored", onRestored);
      layer = created;
      emit();
    }).catch((e) => { creating = false; fail(e); });
  };

  const overlay: SlateGoalViewOverlay = {
    hideDuringTexturePass: () => {
      if (!wanted() || !layer || !layer.isReady()) return [];
      const t = surface.getExperimentalRenderTargets();
      return [t.playersLayer, t.ballLayer];
    },
    onFrame: ({ projection, end }) => {
      if (!wanted()) { layer?.hide(); setArrows(false); return; }
      if (!layer) { ensureLayer(); setArrows(false); return; }
      const stage = surface.getExperimentalRenderTargets().app.stage;
      if (stage.children[stage.children.length - 1] !== layer.container) stage.addChild(layer.container);
      layer.update(projection, end, performance.now(), { size: prefs.size, labels: prefs.labels });
      layer.setVisible(true);
      setArrows(!prefs.arrows && layer.isReady());
    },
    onDetach: () => { layer?.hide(); setArrows(false); },
    onOverlayError: (e) => fail(e),
  };

  const controller: TacticalPlayerController = {
    overlay,
    getSnapshot: () => snapshot,
    subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    setPrefs: (patch) => {
      const next = { ...prefs, ...patch };
      if (next.appearance === prefs.appearance && next.size === prefs.size && next.labels === prefs.labels && next.arrows === prefs.arrows) return;
      prefs = next;
      saveTacticalPlayerPrefs(prefs, options.storage);
      if (patch.appearance === "tacticalPlayer") failed = null; // a fresh request retries after an earlier failure
      if (wanted()) ensureLayer(); else { layer?.hide(); setArrows(false); }
      emit();
    },
    setSupported: (s) => { if (supported === s) return; supported = s; if (!wanted()) { layer?.hide(); setArrows(false); } emit(); },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      canvasCleanup?.(); canvasCleanup = null;
      setArrows(false);
      try { layer?.destroy(); } catch { /* surface already destroyed */ }
      layer = null; listeners.clear();
    },
  };
  if (import.meta.env.DEV && typeof window !== "undefined") {
    (window as unknown as { __tacticalPlayer?: unknown }).__tacticalPlayer = { controller, surface, get layer() { return layer; }, tables: { crop: TACTICAL_PLAYER_NEAR_CROP, scale: TACTICAL_PLAYER_SCALE_MATRIX } }; // dev-server test hook (compiled out of builds)
  }
  return controller;
}
