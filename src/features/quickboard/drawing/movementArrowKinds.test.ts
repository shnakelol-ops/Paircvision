import { Container, Graphics } from "pixi.js";
import { describe, expect, it } from "vitest";

import { MOVEMENT_ARROW_DRAWING_KINDS, isMovementArrowDrawing } from "./movementArrowKinds";
import { createTacticalDrawingController } from "./tacticalDrawingController";
import type { TacticalDrawingKind } from "./tacticalDrawingTypes";

const identityMapper = {
  normalizedToWorld: (point: { x: number; y: number }) => point,
  worldToNormalized: (point: { x: number; y: number }) => point,
};

const ALL_KINDS: TacticalDrawingKind[] = [
  "plain-line",
  "straight-arrow",
  "curved-arrow",
  "dashed-arrow",
  "wavy-line",
  "free-pen",
  "rectangle-zone",
  "circle-zone",
  "angled-zone",
];

describe("movement arrow drawing kinds", () => {
  it("hides exactly the arrow and wavy movement lines", () => {
    expect(ALL_KINDS.filter((kind) => isMovementArrowDrawing({ kind }))).toEqual([
      "straight-arrow",
      "curved-arrow",
      "dashed-arrow",
      "wavy-line",
    ]);
    expect(MOVEMENT_ARROW_DRAWING_KINDS.size).toBe(4);
  });

  it("never classifies zones, plain lines or Free Pen as movement arrows", () => {
    for (const kind of ["plain-line", "free-pen", "rectangle-zone", "circle-zone", "angled-zone"] as const) {
      expect(isMovementArrowDrawing({ kind })).toBe(false);
    }
  });
});

describe("tacticalDrawingController isDrawingVisible (presentation only)", () => {
  function setup(hideArrows: { value: boolean }) {
    const layer = new Container();
    let index = 0;
    const ids = ["L", "A", "W", "Z"];
    const controller = createTacticalDrawingController({
      drawingsLayer: layer,
      previewGraphic: new Graphics(),
      mapperProvider: () => identityMapper,
      createDrawingId: () => ids[index++]!,
      isDrawingVisible: (drawing) => !hideArrows.value || !isMovementArrowDrawing(drawing),
    });
    const draw = (tool: "plain-line" | "straight-arrow" | "wavy-line", y: number) => {
      controller.setTool(tool);
      controller.handlePointerDown({ x: 0, y }, 1);
      controller.handlePointerMove({ x: 30, y }, 1);
      controller.handlePointerUp({ x: 30, y }, 1);
    };
    draw("plain-line", 0);
    draw("straight-arrow", 20);
    draw("wavy-line", 40);
    return { layer, controller };
  }

  it("keeps every drawing visible by default", () => {
    const { layer } = setup({ value: false });
    expect(layer.children.map((c) => c.visible)).toEqual([true, true, true]);
  });

  it("hides only arrow/wavy nodes, keeps the store, node count and undo intact", () => {
    const flag = { value: false };
    const { layer, controller } = setup(flag);
    const before = JSON.stringify(controller.exportSnapshots());
    flag.value = true;
    controller.render();
    expect(layer.children.map((c) => c.visible)).toEqual([true, false, false]); // plain, arrow, wavy
    expect(layer.children).toHaveLength(3);
    expect(JSON.stringify(controller.exportSnapshots())).toBe(before);
    controller.undo(); // removes the newest drawing (the wavy line) even while hidden
    expect(controller.exportSnapshots().map((s) => s.id)).toEqual(["L", "A"]);
    flag.value = false;
    controller.render();
    expect(layer.children.map((c) => c.visible)).toEqual([true, true]);
  });

  it("re-applies the rule when the layer is rebuilt by a later render", () => {
    const flag = { value: true };
    const { layer, controller } = setup(flag);
    controller.render();
    controller.render();
    expect(layer.children.map((c) => c.visible)).toEqual([true, false, false]);
  });
});
