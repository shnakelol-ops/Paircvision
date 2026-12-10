import { beforeEach, describe, expect, it, vi } from "vitest";

const layerInstances: Array<{ isReady: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; setVisible: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn>; rebuildAfterContextRestore: ReturnType<typeof vi.fn>; container: { id: string } }> = [];
let ready = true;

vi.mock("./tacticalPlayerLayer", () => ({
  TacticalPlayerLayer: class {
    isReady = vi.fn(() => ready);
    hide = vi.fn();
    update = vi.fn();
    setVisible = vi.fn();
    destroy = vi.fn();
    rebuildAfterContextRestore = vi.fn();
    container = { id: "overlay" };
    constructor() { layerInstances.push(this as never); }
  },
}));
vi.mock("./tacticalPlayerAssets", () => ({ loadSpriteManifest: vi.fn(async () => ({ frame: 192, ppm: 75, ax: 0.42, ay: 0.8, elevs: [10, 25, 40, 60], atlases: {} })) }));

import { createTacticalPlayerController } from "./tacticalPlayerController";

const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function fakeSurface(rendererName = "webgl") {
  const players = { id: "players" }, ball = { id: "ball" };
  const stage = { children: [] as unknown[], addChild: vi.fn(function (this: { children: unknown[] }, c: unknown) { stage.children.push(c); return c; }) };
  const canvas = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const targets = { app: { renderer: { name: rendererName }, stage, canvas }, playersLayer: players, ballLayer: ball, itemsLayer: { id: "items" }, getItemTypeForNode: () => null };
  return {
    players, ball, stage, canvas,
    surface: {
      getExperimentalRenderTargets: () => targets as never,
      getPlayerViews: () => [], getBallViews: () => [],
      setMovementArrowsVisible: vi.fn(), getMovementArrowsVisible: () => true,
    },
  };
}
const frame = { projection: {} as never, end: "left-end" as const };

describe("tactical player controller", () => {
  beforeEach(() => { layerInstances.length = 0; ready = true; });

  it("defaults to Classic: no layer, nothing hidden, hooks are stable functions", async () => {
    const f = fakeSurface(); const c = createTacticalPlayerController(f.surface as never, { supported: true, storage: memStore() });
    const hooks = { ...c.overlay };
    expect(c.getSnapshot()).toMatchObject({ status: "off", active: false });
    c.overlay.onFrame!(frame); await flush();
    expect(layerInstances).toHaveLength(0);
    expect(c.overlay.hideDuringTexturePass!()).toEqual([]);
    c.setPrefs({ appearance: "tacticalPlayer" }); c.setPrefs({ size: "large" });
    expect(c.overlay.hideDuringTexturePass).toBe(hooks.hideDuringTexturePass); // same function objects: the lens is never recreated
    expect(c.overlay.onFrame).toBe(hooks.onFrame); expect(c.overlay.onDetach).toBe(hooks.onDetach); expect(c.overlay.onOverlayError).toBe(hooks.onOverlayError);
  });

  it("hides exactly the players and ball layers, only once the sprites are ready", async () => {
    const f = fakeSurface(); const c = createTacticalPlayerController(f.surface as never, { supported: true, storage: memStore() });
    c.setPrefs({ appearance: "tacticalPlayer" }); await flush();
    expect(layerInstances).toHaveLength(1); expect(c.getSnapshot()).toMatchObject({ status: "on", active: true });
    ready = false; expect(c.overlay.hideDuringTexturePass!()).toEqual([]);
    ready = true; expect(c.overlay.hideDuringTexturePass!()).toEqual([f.players, f.ball]);
    c.setPrefs({ appearance: "classic" }); expect(c.overlay.hideDuringTexturePass!()).toEqual([]);
  });

  it("an overlay error falls back to Classic, restores arrows and a new request retries", async () => {
    const f = fakeSurface(); const c = createTacticalPlayerController(f.surface as never, { supported: true, storage: memStore() });
    c.setPrefs({ appearance: "tacticalPlayer", arrows: false }); await flush();
    c.overlay.onFrame!(frame); expect(f.surface.setMovementArrowsVisible).toHaveBeenLastCalledWith(false);
    c.overlay.onOverlayError!(new Error("boom"));
    expect(c.getSnapshot()).toMatchObject({ status: "unavailable", active: false, error: "boom" });
    expect(layerInstances[0].destroy).toHaveBeenCalled(); expect(f.surface.setMovementArrowsVisible).toHaveBeenLastCalledWith(true);
    expect(c.overlay.hideDuringTexturePass!()).toEqual([]);
    c.setPrefs({ appearance: "classic" }); c.setPrefs({ appearance: "tacticalPlayer" }); await flush();
    expect(c.getSnapshot().status).toBe("on"); expect(layerInstances).toHaveLength(2);
  });

  it("hides movement arrows only while Tactical Player is drawing, and Top-Down restores them", async () => {
    const f = fakeSurface(); const c = createTacticalPlayerController(f.surface as never, { supported: true, storage: memStore() });
    c.setPrefs({ appearance: "tacticalPlayer", arrows: false }); await flush();
    expect(f.surface.setMovementArrowsVisible).not.toHaveBeenCalled(); // nothing changes until a Goal View frame runs
    c.overlay.onFrame!(frame); expect(f.surface.setMovementArrowsVisible).toHaveBeenLastCalledWith(false);
    c.overlay.onDetach!(); expect(f.surface.setMovementArrowsVisible).toHaveBeenLastCalledWith(true);
    c.overlay.onFrame!(frame); c.setPrefs({ appearance: "classic" }); expect(f.surface.setMovementArrowsVisible).toHaveBeenLastCalledWith(true);
  });

  it("is never offered where unsupported (internal rugby Slate stays Classic)", async () => {
    const f = fakeSurface(); const c = createTacticalPlayerController(f.surface as never, { supported: false, storage: memStore() });
    c.setPrefs({ appearance: "tacticalPlayer" }); c.overlay.onFrame!(frame); await flush();
    expect(layerInstances).toHaveLength(0); expect(c.getSnapshot()).toMatchObject({ supported: false, status: "off", active: false });
    expect(c.overlay.hideDuringTexturePass!()).toEqual([]);
  });

  it("needs WebGL: any other renderer reports unavailable instead of throwing", () => {
    const f = fakeSurface("webgpu"); const c = createTacticalPlayerController(f.surface as never, { supported: true, storage: memStore() });
    c.setPrefs({ appearance: "tacticalPlayer" });
    expect(c.getSnapshot()).toMatchObject({ status: "unavailable", error: "Tactical Player needs WebGL" });
  });

  it("persists device preferences and destroy() releases the layer and arrows", async () => {
    const store = memStore(); const f = fakeSurface(); const c = createTacticalPlayerController(f.surface as never, { supported: true, storage: store });
    c.setPrefs({ appearance: "tacticalPlayer", size: "small" }); await flush();
    expect(JSON.parse(store.getItem("paircvision_tactical_player_v1")!)).toMatchObject({ appearance: "tacticalPlayer", size: "small" });
    c.overlay.onFrame!(frame); c.setPrefs({ arrows: false }); c.overlay.onFrame!(frame); c.destroy();
    expect(layerInstances[0].destroy).toHaveBeenCalled(); expect(f.surface.setMovementArrowsVisible).toHaveBeenLastCalledWith(true);
    expect(createTacticalPlayerController(fakeSurface().surface as never, { supported: true, storage: store }).getSnapshot().prefs).toMatchObject({ appearance: "tacticalPlayer", size: "small", arrows: false });
  });
});
