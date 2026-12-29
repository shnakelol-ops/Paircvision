import type { MovementBoardToken } from "../../movement-board/shell/types";
import type { Replay3DSnapshot } from "./types";

function makeHomeToken(
  num: number,
  x: number,
  y: number,
  color: MovementBoardToken["color"] = "green",
  kitPattern: MovementBoardToken["kitPattern"] = "hoops",
  kitPatternColor: MovementBoardToken["kitPatternColor"] = "yellow",
): MovementBoardToken {
  const isGk = num === 1;
  return {
    id: `home-${num}`,
    number: num,
    color: isGk ? "black" : color,
    kitPattern: isGk ? "plain" : kitPattern,
    kitPatternColor: isGk ? "yellow" : kitPatternColor,
    position: { x, y },
    team: "home",
    playerRole: "team",
  };
}

function makeAwayToken(
  num: number,
  x: number,
  y: number,
  color: MovementBoardToken["color"] = "blue",
  kitPattern: MovementBoardToken["kitPattern"] = "plain",
  kitPatternColor: MovementBoardToken["kitPatternColor"] = "white",
): MovementBoardToken {
  return {
    id: `away-${num}`,
    number: num,
    color,
    kitPattern,
    kitPatternColor,
    position: { x, y },
    team: "away",
    playerRole: "bib",
  };
}

/**
 * Built-in Gaelic football demonstration routines using PáircVision's exact
 * Tactical Slate data model, allowing immediate verification of GK kickouts,
 * catching, handpassing, kickpassing, sprinting, and shooting.
 */
export const DEMO_REPLAY_ROUTINES: readonly Replay3DSnapshot[] = [
  {
    routineName: "Kickout Off the Arc → Handpass → Point",
    sport: "gaelic",
    tokens: [
      makeHomeToken(1, 14.5, 50),
      makeHomeToken(2, 23, 24),
      makeHomeToken(3, 27, 42),
      makeHomeToken(4, 23, 76),
      makeHomeToken(5, 42, 22),
      makeHomeToken(6, 36, 50),
      makeHomeToken(7, 42, 78),
      makeHomeToken(8, 50, 38),
      makeHomeToken(9, 50, 62),
      makeHomeToken(10, 64, 25),
      makeHomeToken(11, 64, 50),
      makeHomeToken(12, 64, 75),
      makeHomeToken(13, 80, 24),
      makeHomeToken(14, 81, 50),
      makeHomeToken(15, 80, 76),
      // Opposition press
      makeAwayToken(6, 44, 48),
      makeAwayToken(8, 54, 40),
      makeAwayToken(9, 54, 60),
      makeAwayToken(3, 84, 52),
      makeAwayToken(1, 95, 50, "red"),
    ],
    routes: [
      // #3 breaks diagonally off the 40m arc past the 45m line
      {
        playerId: "home-3",
        points: [
          { x: 27, y: 42 },
          { x: 34, y: 36 },
          { x: 46, y: 31 },
          { x: 54, y: 35 },
        ],
        delayMs: 120,
      },
      // #8 loops around #3 to take a Gaelic handpass at pace
      {
        playerId: "home-8",
        points: [
          { x: 50, y: 38 },
          { x: 56, y: 38 },
          { x: 65, y: 39 },
        ],
        delayMs: 450,
      },
      // #14 peels off full-back into scoring zone for kickpass + shot
      {
        playerId: "home-14",
        points: [
          { x: 81, y: 50 },
          { x: 76, y: 46 },
          { x: 79, y: 43 },
        ],
        delayMs: 1100,
      },
      // Decoy arc movement by #2, #4, #6
      {
        playerId: "home-2",
        points: [
          { x: 23, y: 24 },
          { x: 27, y: 18 },
        ],
        delayMs: 0,
      },
      {
        playerId: "home-4",
        points: [
          { x: 23, y: 76 },
          { x: 28, y: 82 },
        ],
        delayMs: 0,
      },
      // Opposition trackers
      {
        playerId: "away-8",
        points: [
          { x: 54, y: 40 },
          { x: 61, y: 40 },
        ],
        delayMs: 600,
      },
      {
        playerId: "away-3",
        points: [
          { x: 84, y: 52 },
          { x: 81, y: 46 },
        ],
        delayMs: 1200,
      },
    ],
    ballState: { carrierId: "home-1", ballType: "footballMedium" },
    passEvents: [
      // GK #1 driven kickout to #3 off the arc
      { id: "p1", fromPlayerId: "home-1", toPlayerId: "home-3", delayMs: 320 },
      // #3 Gaelic handpass to looping #8
      { id: "p2", fromPlayerId: "home-3", toPlayerId: "home-8", delayMs: 1750 },
      // #8 diagonal kickpass inside to #14
      { id: "p3", fromPlayerId: "home-8", toPlayerId: "home-14", delayMs: 2850 },
    ],
    shotEvents: [
      // #14 turns and kicks a point over the bar
      { id: "s1", shooterId: "home-14", delayMs: 380 },
    ],
    zones: [
      { id: "z1", shape: "rect", color: "green", label: "Scoring Zone", x: 74, y: 36, width: 16, height: 28 },
    ],
    trainingItems: [],
    drawings: [],
  },
  {
    routineName: "Left-Pod Kickout → Switch → Finish",
    sport: "gaelic",
    tokens: [
      makeHomeToken(1, 14.5, 50),
      makeHomeToken(2, 26, 28),
      makeHomeToken(3, 28, 40),
      makeHomeToken(6, 29, 50),
      makeHomeToken(7, 28, 60),
      makeHomeToken(4, 26, 72),
      // Left-flank pod (#8, #9, #10, #11, #12)
      makeHomeToken(8, 44, 72),
      makeHomeToken(9, 47, 68),
      makeHomeToken(10, 49, 76),
      makeHomeToken(11, 52, 71),
      makeHomeToken(12, 46, 80),
      // Central link & deep forwards
      makeHomeToken(5, 54, 48),
      makeHomeToken(13, 76, 24),
      makeHomeToken(14, 78, 50),
      makeHomeToken(15, 76, 74),
      // Opposition
      makeAwayToken(8, 49, 64),
      makeAwayToken(9, 53, 74),
      makeAwayToken(6, 62, 50),
      makeAwayToken(1, 95, 50, "red"),
    ],
    routes: [
      // #9 bursts diagonally out of the left pod into central space
      {
        playerId: "home-9",
        points: [
          { x: 47, y: 68 },
          { x: 52, y: 58 },
          { x: 58, y: 52 },
        ],
        delayMs: 180,
      },
      // #5 links on the inside shoulder for a rapid handpass
      {
        playerId: "home-5",
        points: [
          { x: 54, y: 48 },
          { x: 63, y: 46 },
          { x: 69, y: 42 },
        ],
        delayMs: 650,
      },
      // #13 attacks back post on the far wing
      {
        playerId: "home-13",
        points: [
          { x: 76, y: 24 },
          { x: 80, y: 32 },
          { x: 83, y: 39 },
        ],
        delayMs: 1200,
      },
      // Arc players shift laterally
      {
        playerId: "home-3",
        points: [
          { x: 28, y: 40 },
          { x: 28, y: 34 },
        ],
        delayMs: 0,
      },
      {
        playerId: "home-7",
        points: [
          { x: 28, y: 60 },
          { x: 28, y: 66 },
        ],
        delayMs: 0,
      },
    ],
    ballState: { carrierId: "home-1", ballType: "footballMedium" },
    passEvents: [
      { id: "p1", fromPlayerId: "home-1", toPlayerId: "home-9", delayMs: 280 },
      { id: "p2", fromPlayerId: "home-9", toPlayerId: "home-5", delayMs: 1950 },
      { id: "p3", fromPlayerId: "home-5", toPlayerId: "home-13", delayMs: 3100 },
    ],
    shotEvents: [{ id: "s1", shooterId: "home-13", delayMs: 350 }],
    zones: [
      { id: "z1", shape: "circle", color: "yellow", label: "Left Pod", x: 48, y: 73, radius: 9 },
    ],
    trainingItems: [],
    drawings: [],
  },
  {
    routineName: "8v8 Scoring-Zone Recycle & 1s Pop",
    sport: "gaelic",
    tokens: [
      makeHomeToken(8, 56, 38, "yellow", "plain", "green"),
      makeHomeToken(9, 58, 62, "yellow", "plain", "green"),
      makeHomeToken(10, 68, 24, "yellow", "plain", "green"),
      makeHomeToken(11, 69, 48, "yellow", "plain", "green"),
      makeHomeToken(12, 68, 76, "yellow", "plain", "green"),
      makeHomeToken(13, 82, 26, "yellow", "plain", "green"),
      makeHomeToken(14, 83, 50, "yellow", "plain", "green"),
      makeHomeToken(15, 82, 74, "yellow", "plain", "green"),
      // Defending 7 + GK
      makeAwayToken(1, 96, 50, "red"),
      makeAwayToken(2, 85, 28, "blue"),
      makeAwayToken(3, 86, 50, "blue"),
      makeAwayToken(4, 85, 72, "blue"),
      makeAwayToken(5, 73, 28, "blue"),
      makeAwayToken(6, 75, 50, "blue"),
      makeAwayToken(7, 73, 72, "blue"),
    ],
    routes: [
      // #14 shows toward the 20m, draws #3/#6 double-team, pops to looping #8
      {
        playerId: "home-14",
        points: [
          { x: 83, y: 50 },
          { x: 79, y: 49 },
        ],
        delayMs: 100,
      },
      // #8 loops around #14's shoulder
      {
        playerId: "home-8",
        points: [
          { x: 56, y: 38 },
          { x: 68, y: 40 },
          { x: 76, y: 44 },
          { x: 79, y: 38 },
        ],
        delayMs: 0,
      },
      // #11 creates separation at 26m central-left scoring pocket
      {
        playerId: "home-11",
        points: [
          { x: 69, y: 48 },
          { x: 73, y: 57 },
          { x: 79, y: 58 },
        ],
        delayMs: 550,
      },
      // #3 & #6 pinch onto #14
      {
        playerId: "away-3",
        points: [
          { x: 86, y: 50 },
          { x: 81, y: 50 },
        ],
        delayMs: 150,
      },
      {
        playerId: "away-6",
        points: [
          { x: 75, y: 50 },
          { x: 78, y: 48 },
        ],
        delayMs: 150,
      },
    ],
    ballState: { carrierId: "home-13", ballType: "footballMedium" },
    passEvents: [
      // #13 early handpass/pop inside to #14
      { id: "p1", fromPlayerId: "home-13", toPlayerId: "home-14", delayMs: 150 },
      // #14 1-second pop handpass to looping #8
      { id: "p2", fromPlayerId: "home-14", toPlayerId: "home-8", delayMs: 1200 },
      // #8 recycles to #11 in the 26m scoring zone
      { id: "p3", fromPlayerId: "home-8", toPlayerId: "home-11", delayMs: 2250 },
    ],
    shotEvents: [{ id: "s1", shooterId: "home-11", delayMs: 320 }],
    zones: [
      { id: "z1", shape: "rect", color: "green", label: "20–35m Zone", x: 73, y: 38, width: 13, height: 26 },
    ],
    trainingItems: [
      { id: "c1", type: "cone", x: 56, y: 20 },
      { id: "c2", type: "cone", x: 56, y: 80 },
    ],
    drawings: [],
  },
];
