import { Container } from "pixi.js";
import { describe, expect, it } from "vitest";
import { resolveBallDrawRadius } from "../../../engine/pixi/createTacticalPadLiteSurface";
import type { BallState, MovementBoardToken } from "../../../movement-board/shell/types";
import { createSequenceTacticalPlayerSurface, type SequenceTacticalPlayerShell } from "./sequenceTacticalPlayerSurface";

const token = (over: Partial<MovementBoardToken>): MovementBoardToken => ({
  id: "t", number: 7, color: "red", position: { x: 50, y: 50 }, ...over,
});

function fakeShell(tokens: MovementBoardToken[], ball: BallState = {}) {
  const ballGroup = new Container();
  const ballLayer = new Container();
  ballLayer.addChild(ballGroup);
  const world = new Container();
  const tokenLayer = new Container();
  const state = { tokens, ball, world: new Map<string, { x: number; y: number }>(tokens.map((t, i) => [t.id, { x: 10 + i, y: 20 + i }])) };
  const shell: SequenceTacticalPlayerShell = {
    getExperimentalRenderTargets: () => ({ app: {} as never, world, tokenLayer, ballLayer }),
    getTokens: () => state.tokens,
    getTokenWorldPosition: (id) => state.world.get(id) ?? null,
    getBallState: () => state.ball,
  };
  return { shell, state, ballGroup, ballLayer, tokenLayer, world };
}

describe("Tactical Player surface for Tactical Sequence (read-only adapter)", () => {
  it("describes tokens from live shell data: team, goalkeeper, kit, label, world position", () => {
    const f = fakeShell([
      token({ id: "gk", number: 1, color: "yellow" }),
      token({ id: "p7", number: 7, color: "red", kitPattern: "hoops", kitPatternColor: "white", label: "J" }),
      token({ id: "opp", number: 1, color: "blue", team: "away" }),
      token({ id: "bib", number: 4, color: "orange", playerRole: "bib" }),
    ]);
    const v = Object.fromEntries(createSequenceTacticalPlayerSurface(f.shell).getPlayerViews().map((x) => [x.id, x]));
    expect(v.gk).toMatchObject({ team: "BLUE", isGoalkeeper: true, kitBaseColor: "yellow", kitPattern: "plain", label: "1", worldX: 10, worldY: 20 });
    expect(v.p7).toMatchObject({ team: "BLUE", isGoalkeeper: false, kitPattern: "hoops", kitPatternColor: "white", label: "J", worldX: 11, worldY: 21 });
    expect(v.p7.kitBaseColorNumeric).toBe(0xdc2626);
    // opposition and bibs keep their distinction (other attacking direction, own kit); opposition #1 is not "the" goalkeeper
    expect(v.opp).toMatchObject({ team: "RED", isGoalkeeper: false, kitBaseColor: "blue" });
    expect(v.bib).toMatchObject({ team: "RED", kitBaseColor: "orange" });
    expect(Object.values(v).every((x) => x.visible)).toBe(true);
  });

  it("skips ghost tokens and tokens without a world position, and never mutates the shell data", () => {
    const tokens = [token({ id: "a" }), token({ id: "ghost", isGhost: true }), token({ id: "b" })];
    const f = fakeShell(tokens);
    f.state.world.delete("b");
    const before = JSON.stringify(tokens);
    expect(createSequenceTacticalPlayerSurface(f.shell).getPlayerViews().map((x) => x.id)).toEqual(["a"]);
    expect(JSON.stringify(tokens)).toBe(before);
  });

  it("describes the one ball: carried, free and in flight, from the ball node", () => {
    const f = fakeShell([token({ id: "a" })], { carrierId: "a", ballType: "sliotarMedium" });
    f.ballGroup.position.set(33, 44);
    const surface = createSequenceTacticalPlayerSurface(f.shell);
    expect(surface.getBallViews()).toEqual([{
      id: "sequence-ball", type: "sliotar", worldX: 33, worldY: 44, scale: 1,
      radiusWorld: resolveBallDrawRadius("sliotar"), attachedPlayerId: "a", isFree: false, visible: true,
    }]);
    // a pass or shot clears the carrier: the ball is free and drawn where it flies
    f.state.ball = { ballType: "footballMedium" };
    f.ballGroup.position.set(60, 61);
    expect(surface.getBallViews()[0]).toMatchObject({ type: "football", worldX: 60, worldY: 61, attachedPlayerId: null, isFree: true });
    // no ball on the pitch: the shell hides its node
    f.ballGroup.visible = false;
    expect(surface.getBallViews()[0].visible).toBe(false);
  });

  it("maps every Sequence ball type to the type the sprite layer sizes it by", () => {
    const f = fakeShell([]);
    const surface = createSequenceTacticalPlayerSurface(f.shell);
    const seen = (["footballSmall", "footballMedium", "sliotarSmall", "sliotarMedium"] as const).map((ballType) => {
      f.state.ball = { ballType };
      return surface.getBallViews()[0].type;
    });
    expect(seen).toEqual(["footballSmall", "football", "sliotarSmall", "sliotar"]);
  });

  it("exposes the shell's own layers; the ball node resolves to the current ball type only", () => {
    const f = fakeShell([], { ballType: "footballSmall" });
    const targets = createSequenceTacticalPlayerSurface(f.shell).getExperimentalRenderTargets();
    expect(targets.playersLayer).toBe(f.tokenLayer);
    expect(targets.ballLayer).toBe(f.ballLayer);
    expect(targets.getItemTypeForNode(f.ballGroup)).toBe("footballSmall");
    expect(targets.getItemTypeForNode(new Container())).toBeNull();
  });

  it("has no Movement Arrows to hide", () => {
    const surface = createSequenceTacticalPlayerSurface(fakeShell([]).shell);
    expect(() => surface.setMovementArrowsVisible(false)).not.toThrow();
    expect(surface.getMovementArrowsVisible()).toBe(true);
  });
});
