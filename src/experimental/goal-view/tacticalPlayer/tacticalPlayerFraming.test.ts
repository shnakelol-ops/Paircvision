// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  CLASSIC_GOAL_VIEW_FRAMING,
  DEFAULT_GOAL_VIEW_CAMERA,
  GOAL_VIEW_DISTANCES,
  cameraForDistance,
  type GoalViewFramingProfile,
} from "../goalViewCamera";
import { useSequenceGoalView } from "../sequenceGoalView";
import {
  TACTICAL_PLAYER_FRAMING,
  TACTICAL_PLAYER_NEAR_CROP,
  TACTICAL_PLAYER_SCALE_MATRIX,
  TACTICAL_PLAYER_VERTICAL_SHIFT,
  distanceFromCamera,
  tacticalPlayerCameraFor,
  tacticalPlayerScale,
} from "./tacticalPlayerFraming";
import { TACTICAL_PLAYER_SIZES } from "./tacticalPlayerPrefs";

describe("Tactical Player framing profile", () => {
  it("Classic framing is exactly the existing camera presets with Balanced as the default", () => {
    expect(CLASSIC_GOAL_VIEW_FRAMING.defaultDistance).toBe("balanced");
    for (const { id } of GOAL_VIEW_DISTANCES) expect(CLASSIC_GOAL_VIEW_FRAMING.cameraFor(id)).toEqual(cameraForDistance(id));
  });

  it("Tactical Player starts on Near and only changes the framing (crop, shift), never the camera position", () => {
    expect(TACTICAL_PLAYER_FRAMING.defaultDistance).toBe("near");
    for (const { id } of GOAL_VIEW_DISTANCES) {
      const c = tacticalPlayerCameraFor(id);
      expect({ ...c, nearCropUnits: 0, verticalShift: undefined }).toEqual({ ...DEFAULT_GOAL_VIEW_CAMERA, nearCropUnits: 0, verticalShift: undefined });
    }
  });

  it("keeps the owner-approved Near framing; sizes are the Stage 6 legibility matrix", () => {
    expect(TACTICAL_PLAYER_NEAR_CROP.near).toBe(65);
    expect(TACTICAL_PLAYER_VERTICAL_SHIFT.near).toBe(0);
    expect(TACTICAL_PLAYER_SCALE_MATRIX.small.near).toBe(2.7);
    expect(TACTICAL_PLAYER_SCALE_MATRIX.normal.near).toBe(3.7);
    expect(TACTICAL_PLAYER_SCALE_MATRIX.large.near).toBe(4.0);
  });

  it("Stage 7: Small and Normal are the accepted Stage 6 values; Large is ~10-15% below its Stage 6 value yet still above Normal", () => {
    expect(TACTICAL_PLAYER_SCALE_MATRIX.small).toEqual({ near: 2.7, balanced: 3.1, wide: 3.6 });
    expect(TACTICAL_PLAYER_SCALE_MATRIX.normal).toEqual({ near: 3.7, balanced: 4.2, wide: 4.7 });
    const stage6Large = { near: 4.6, balanced: 5.2, wide: 5.7 } as const;
    for (const { id } of GOAL_VIEW_DISTANCES) {
      const k = TACTICAL_PLAYER_SCALE_MATRIX.large[id] / stage6Large[id];
      expect(k).toBeGreaterThanOrEqual(0.85);
      expect(k).toBeLessThanOrEqual(0.9);
      expect(TACTICAL_PLAYER_SCALE_MATRIX.large[id]).toBeGreaterThan(TACTICAL_PLAYER_SCALE_MATRIX.normal[id]);
      expect(TACTICAL_PLAYER_SCALE_MATRIX.normal[id]).toBeGreaterThan(TACTICAL_PLAYER_SCALE_MATRIX.small[id]);
    }
  });

  it("scale is continuous in the camera crop: in-between crops interpolate and never jump", () => {
    const at = (crop: number) => tacticalPlayerScale("normal", { ...DEFAULT_GOAL_VIEW_CAMERA, nearCropUnits: crop });
    let prev = at(0);
    for (let c = 0; c <= 80; c += 0.5) { const s = at(c); expect(Math.abs(s - prev)).toBeLessThan(0.1); prev = s; }
    const mid = (TACTICAL_PLAYER_NEAR_CROP.balanced + TACTICAL_PLAYER_NEAR_CROP.near) / 2;
    expect(at(mid)).toBeCloseTo((TACTICAL_PLAYER_SCALE_MATRIX.normal.balanced + TACTICAL_PLAYER_SCALE_MATRIX.normal.near) / 2, 6);
    expect(at(-10)).toBe(TACTICAL_PLAYER_SCALE_MATRIX.normal.wide);
    expect(at(500)).toBe(TACTICAL_PLAYER_SCALE_MATRIX.normal.near);
  });

  it("crop widens from Wide to Near, and scale never shrinks as the camera moves away", () => {
    expect(TACTICAL_PLAYER_NEAR_CROP.wide).toBeLessThanOrEqual(TACTICAL_PLAYER_NEAR_CROP.balanced);
    expect(TACTICAL_PLAYER_NEAR_CROP.balanced).toBeLessThan(TACTICAL_PLAYER_NEAR_CROP.near);
    for (const size of TACTICAL_PLAYER_SIZES) {
      const m = TACTICAL_PLAYER_SCALE_MATRIX[size];
      expect(m.balanced).toBeGreaterThanOrEqual(m.near);
      expect(m.wide).toBeGreaterThanOrEqual(m.balanced);
      // bounded: never more than 1.5x the approved Near size
      expect(m.wide / m.near).toBeLessThanOrEqual(1.5);
    }
  });

  it("maps a camera back to its distance preset and picks the matching scale", () => {
    for (const { id } of GOAL_VIEW_DISTANCES) {
      expect(distanceFromCamera(tacticalPlayerCameraFor(id))).toBe(id);
      for (const size of TACTICAL_PLAYER_SIZES) {
        expect(tacticalPlayerScale(size, tacticalPlayerCameraFor(id))).toBe(TACTICAL_PLAYER_SCALE_MATRIX[size][id]);
      }
    }
  });
});

describe("useGoalView with framing profiles", () => {
  it("each profile remembers its own distance: Tactical Player defaults to Near, Classic keeps Balanced", () => {
    type Props = { framing: GoalViewFramingProfile };
    const { result, rerender } = renderHook(({ framing }: Props) => useSequenceGoalView(null, framing), {
      initialProps: { framing: CLASSIC_GOAL_VIEW_FRAMING } as Props,
    });
    expect(result.current.camera.distance).toBe("balanced");
    rerender({ framing: TACTICAL_PLAYER_FRAMING });
    expect(result.current.camera.distance).toBe("near");
    act(() => result.current.camera.cycleDistance()); // Tactical Player: near -> wide
    expect(result.current.camera.distance).toBe("wide");
    rerender({ framing: CLASSIC_GOAL_VIEW_FRAMING });
    expect(result.current.camera.distance).toBe("balanced"); // Classic untouched
    rerender({ framing: TACTICAL_PLAYER_FRAMING });
    expect(result.current.camera.distance).toBe("wide"); // Tactical Player remembered
  });

  it("Reset Camera keeps the Tactical Player distance", () => {
    const { result } = renderHook(() => useSequenceGoalView(null, TACTICAL_PLAYER_FRAMING));
    act(() => result.current.setMode("left-end"));
    act(() => result.current.camera.cycleDistance());
    const d = result.current.camera.distance;
    act(() => result.current.camera.reset());
    expect(result.current.camera.distance).toBe(d);
  });
});
