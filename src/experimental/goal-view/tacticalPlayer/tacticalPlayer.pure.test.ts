import { describe, expect, it } from "vitest";
import {
  DEFAULT_TACTICAL_PLAYER_PREFS, TACTICAL_PLAYER_SCALE, TACTICAL_PLAYER_STORAGE_KEY,
  loadTacticalPlayerPrefs, sanitizeTacticalPlayerPrefs, saveTacticalPlayerPrefs,
} from "./tacticalPlayerPrefs";
import {
  GOALKEEPER_SETTLE_MS, HEADING_GATE_WORLD, HEADING_TELEPORT_WORLD, createHeadingState, defaultFacing, goalkeeperFacing,
  resolveFacing, settleGoalkeeperHeading, trackHeading,
} from "./tacticalPlayerHeading";
import {
  darken, deriveKit, elevationFromRatio, elevationOrder, heightLaw, luminance, resolveMaskPattern, yawFrameIndex,
} from "./tacticalPlayerMath";

const memStore = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("tactical player prefs", () => {
  it("defaults to Classic, Normal, labels and arrows on", () => {
    expect(loadTacticalPlayerPrefs(memStore())).toEqual({ appearance: "classic", size: "normal", labels: true, arrows: true });
  });
  it("uses the owner-approved scales", () => {
    expect(TACTICAL_PLAYER_SCALE).toEqual({ small: 2.0, normal: 2.6, large: 3.0 });
  });
  it("round-trips and sanitises junk", () => {
    const s = memStore();
    saveTacticalPlayerPrefs({ appearance: "tacticalPlayer", size: "large", labels: false, arrows: false }, s);
    expect(loadTacticalPlayerPrefs(s)).toEqual({ appearance: "tacticalPlayer", size: "large", labels: false, arrows: false });
    s.m.set(TACTICAL_PLAYER_STORAGE_KEY, "{not json");
    expect(loadTacticalPlayerPrefs(s)).toEqual(DEFAULT_TACTICAL_PLAYER_PREFS);
    expect(sanitizeTacticalPlayerPrefs({ appearance: "x", size: 9, labels: "y", arrows: 1 })).toEqual(DEFAULT_TACTICAL_PLAYER_PREFS);
    expect(loadTacticalPlayerPrefs(null)).toEqual(DEFAULT_TACTICAL_PLAYER_PREFS);
  });
});

describe("heading tracker", () => {
  it("takes no heading until the gate distance is travelled", () => {
    const h = createHeadingState();
    trackHeading(h, 10, 10, 0);
    trackHeading(h, 10 + HEADING_GATE_WORLD * 0.5, 10, 16);
    expect(h.has).toBe(false);
    trackHeading(h, 10 + HEADING_GATE_WORLD * 1.1, 10, 32);
    expect(h.has).toBe(true);
    expect(h.hx).toBeCloseTo(1, 5);
  });
  it("teleport guard: a jump larger than the limit resets instead of turning the player", () => {
    const h = createHeadingState();
    trackHeading(h, 10, 10, 0);
    for (let i = 1; i <= 5; i++) trackHeading(h, 10 + i * 2, 10, i * 16);
    expect(h.has).toBe(true);
    trackHeading(h, 10 + 10 + HEADING_TELEPORT_WORLD + 20, 60, 200);
    expect(h.has).toBe(false);
    trackHeading(h, 10 + 10 + HEADING_TELEPORT_WORLD + 22, 60, 216);
    trackHeading(h, 10 + 10 + HEADING_TELEPORT_WORLD + 24, 60, 232);
    expect(h.has).toBe(true);
    expect(h.hx).toBeGreaterThan(0.99);
  });
  it("default facing is towards the attacking goal", () => {
    expect(defaultFacing("BLUE")).toEqual({ x: 1, y: 0 });
    expect(defaultFacing("RED")).toEqual({ x: -1, y: 0 });
  });
});

describe("goalkeeper facing (renderer-only)", () => {
  it("faces outfield, away from the goal they defend, at either end and for either team", () => {
    expect(goalkeeperFacing(12.8)).toEqual({ x: 1, y: 0 }); // keeper at the low-x goal looks up the pitch
    expect(goalkeeperFacing(147.2)).toEqual({ x: -1, y: 0 }); // keeper at the high-x goal looks down the pitch
    const h = createHeadingState();
    for (const team of ["BLUE", "RED"] as const) {
      expect(resolveFacing(h, { team, isGoalkeeper: true, worldX: 12.8 })).toEqual({ x: 1, y: 0 });
      expect(resolveFacing(h, { team, isGoalkeeper: true, worldX: 147.2 })).toEqual({ x: -1, y: 0 });
    }
  });
  it("outfield players keep the team default and never depend on position", () => {
    const h = createHeadingState();
    expect(resolveFacing(h, { team: "BLUE", isGoalkeeper: false, worldX: 147 })).toEqual({ x: 1, y: 0 });
    expect(resolveFacing(h, { team: "RED", isGoalkeeper: false, worldX: 12 })).toEqual({ x: -1, y: 0 });
  });
  it("a movement heading always wins while there is one, then the stationary default returns", () => {
    const h = createHeadingState();
    trackHeading(h, 12, 50, 0);
    for (let i = 1; i <= 5; i++) { trackHeading(h, 12 - i * 2, 50, i * 16); settleGoalkeeperHeading(h, 12 - i * 2, 50, i * 16); }
    expect(h.has).toBe(true);
    expect(resolveFacing(h, { team: "BLUE", isGoalkeeper: true, worldX: 2 }).x).toBeLessThan(0); // still moving at the goal: meaningful heading kept
    // stands still, pointing back at his own goal, for long enough: the stationary default (outfield) returns
    settleGoalkeeperHeading(h, 2, 50, 100); // (the keeper last moved at t = 80)
    settleGoalkeeperHeading(h, 2, 50, 80 + GOALKEEPER_SETTLE_MS - 1);
    expect(h.has).toBe(true);
    settleGoalkeeperHeading(h, 2, 50, 80 + GOALKEEPER_SETTLE_MS + 1);
    expect(h.has).toBe(false);
    expect(resolveFacing(h, { team: "BLUE", isGoalkeeper: true, worldX: 2 })).toEqual({ x: 1, y: 0 });
  });
  it("a heading that points into play or sideways is kept when the keeper stops", () => {
    const h = createHeadingState();
    trackHeading(h, 12, 50, 0);
    for (let i = 1; i <= 5; i++) { trackHeading(h, 12 + i * 2, 50, i * 16); settleGoalkeeperHeading(h, 12 + i * 2, 50, i * 16); }
    settleGoalkeeperHeading(h, 22, 50, 200);
    settleGoalkeeperHeading(h, 22, 50, 200 + GOALKEEPER_SETTLE_MS * 3);
    expect(h.has).toBe(true);
    expect(h.hx).toBeGreaterThan(0.99);
  });
  it("keeps the teleport guard: a phase jump clears the heading and the settle timer", () => {
    const h = createHeadingState();
    trackHeading(h, 12, 50, 0);
    for (let i = 1; i <= 5; i++) { trackHeading(h, 12 + i * 2, 50, i * 16); settleGoalkeeperHeading(h, 12 + i * 2, 50, i * 16); }
    trackHeading(h, 12 + 10 + HEADING_TELEPORT_WORLD + 20, 50, 200);
    expect(h.has).toBe(false);
    expect(h.stillInit).toBe(false);
  });
});

describe("sprite maths", () => {
  it("yaw frame 0 faces away from the camera and rotates with camera yaw", () => {
    expect(yawFrameIndex(0, 1, 0)).toBe(0);
    expect(yawFrameIndex(0, -1, 0)).toBe(8);
    expect(yawFrameIndex(1, 0, 0)).toBe(4);
    expect(yawFrameIndex(0, 1, Math.PI / 2)).toBe(4);
  });
  it("elevation order starts with the nearest bin and the height law is monotonic", () => {
    expect(elevationOrder(52)[0]).toBe(3);
    expect(elevationOrder(48)[0]).toBe(2);
    expect(elevationOrder(12)[0]).toBe(0);
    expect(elevationFromRatio(1)).toBeCloseTo(90);
    expect(heightLaw(10)).toBeGreaterThan(heightLaw(60));
  });
  it("derives a readable kit and falls back to plain for unmasked patterns", () => {
    const light = deriveKit(0xf4f6f4, "plain", 0xf4f6f4);
    const dark = deriveKit(0x1d4ed8, "hoops", 0xfacc15);
    expect(luminance(light.number)).toBeLessThan(0.5);
    expect(luminance(dark.number)).toBeGreaterThan(0.5);
    expect(dark.socks).toBe(0xfacc15);
    expect(luminance(darken(0xffffff, 0.5))).toBeLessThan(luminance(0xffffff));
    expect(resolveMaskPattern("stripes", false)).toBe("plain");
    expect(resolveMaskPattern("hoops", false)).toBe("hoops");
    expect(resolveMaskPattern("hoops", true)).toBe("plain");
  });
});
