// Gaelic football Event Stats match facts, produced by a possession state machine.
// The arbitrary draws abstract actions; fixtureOf interprets them, so every
// shrunk input is still a legal match. No production types or calculations here.
import * as fc from "fast-check";

export const sides = ["FOR", "OPP"] as const;
export type Side = typeof sides[number];
export const other = (side: Side): Side => side === "FOR" ? "OPP" : "FOR";

export const restartMethods = ["Clean", "Break", "Foul"] as const;
export const turnoverMethods = ["Tackle", "Interception", "HP Error", "KP Error", "Overcarried"] as const;
const missTiles = ["Short", "Block/Save", "Post"] as const;
const cardTiles = ["Yellow", "Sin Bin", "Red"] as const;
const kinds = ["turnover", "goal", "point", "two", "two45", "wide", "miss", "free", "card", "fortyFive", "sideline"] as const;

// Pitch coordinate in permille, biased towards third and half boundaries. Exactly
// 0.5 is avoided: "own half" at the halfway line is ambiguous between directions.
const coord = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 20, max: 980 }) },
  { weight: 1, arbitrary: fc.constantFrom(332, 334, 499, 501, 666, 668, 20, 980) },
).map(n => (n === 500 ? 501 : n));
// Seconds since the previous tap, with the 45/60/90 second windows and their edges.
const gap = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 2, max: 25 }) },
  { weight: 2, arbitrary: fc.integer({ min: 26, max: 75 }) },
  { weight: 2, arbitrary: fc.constantFrom(44, 45, 46, 59, 60, 61, 89, 90, 91) },
);
const action = fc.record({
  kind: fc.oneof(
    { weight: 7, arbitrary: fc.constant("turnover" as const) },
    { weight: 2, arbitrary: fc.constant("goal" as const) },
    { weight: 5, arbitrary: fc.constant("point" as const) },
    { weight: 2, arbitrary: fc.constant("two" as const) },
    { weight: 1, arbitrary: fc.constant("two45" as const) },
    { weight: 3, arbitrary: fc.constant("wide" as const) },
    { weight: 2, arbitrary: fc.constant("miss" as const) },
    { weight: 2, arbitrary: fc.constant("free" as const) },
    { weight: 1, arbitrary: fc.constantFrom("card" as const, "fortyFive" as const, "sideline" as const) },
  ),
  pick: fc.nat(59), flag: fc.boolean(), x: coord, y: coord, gap,
  restartMethod: fc.constantFrom(...restartMethods), retain: fc.boolean(),
  restartTapped: fc.oneof({ weight: 9, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
  player: fc.option(fc.integer({ min: 1, max: 15 }), { nil: null, freq: 3 }),
});
const half = fc.array(action, { maxLength: 40, size: "max" });
export const matchArb = fc.record({
  attackDirection: fc.constantFrom("right" as const, "left" as const),
  firstOwner: fc.constantFrom(...sides),
  secondOwner: fc.constantFrom(...sides),
  restartsRecorded: fc.oneof({ weight: 9, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
  first: half,
  second: half,
});
export type MatchCaseInput = typeof matchArb extends fc.Arbitrary<infer T> ? T : never;
export type Action = MatchCaseInput["first"][number];
export type Family = "RESTART" | "TURNOVER" | "GOAL" | "POINT" | "TWO_POINT" | "WIDE" | "SHOT" | "FREE" | "DISCIPLINE" | "FORTY_FIVE" | "SIDELINE";
export type Tap = {
  id: string; family: Family; row: Side; owner?: Side; tile: string; half: 1 | 2; clock: number;
  nx: number; ny: number; player: { team: Side; number: number } | null;
};
export type Fixture = {
  matchId: string; title: string; sport: "football"; homeTeam: string; awayTeam: string;
  attackDirection: "right" | "left"; halfDurationMinutes: 30;
  squads: Record<Side, { number: number; name: string }[]>; steps: { op: "tag"; ev: Tap }[];
  reviewOps: [];
};

export function fixtureOf(input: MatchCaseInput): Fixture {
  const steps: Fixture["steps"] = [];
  const add = (e: Omit<Tap, "id">) => steps.push({ op: "tag", ev: { ...e, id: `synthetic-${steps.length + 1}` } });
  for (const h of [1, 2] as const) {
    const actions = h === 1 ? input.first : input.second;
    const goalRight = (team: Side) => (team === "FOR") === ((input.attackDirection === "right") === (h === 1));
    let ball: Side | null = null;
    let nextOwner: Side = h === 1 ? input.firstOwner : input.secondOwner;
    let clock = 5;
    for (const a of actions) {
      clock += a.gap;
      if (clock > 1700) break; // a restart, free or 45 can add up to 80 s within one action
      const player = (team: Side) => a.player === null ? null : { team, number: a.player };
      const ny = a.y / 1000, nx = a.x / 1000;
      if (ball === null) {
        const winner: Side = a.retain ? nextOwner : other(nextOwner);
        if (input.restartsRecorded && a.restartTapped) {
          add({ family: "RESTART", tile: a.restartMethod, row: winner, owner: nextOwner, half: h, clock,
            nx: goalRight(nextOwner) ? 0.22 : 0.78, ny, player: player(winner) });
          clock += 2 + (a.pick % 5);
        }
        ball = winner;
      }
      const attackX = (distance: number) => goalRight(ball!) ? 1 - distance : distance;
      // Shot distance: inside the arc for goals and points, outside it for two-pointers.
      const inside = 0.05 + (a.x % 200) / 1000, outside = 0.31 + (a.x % 150) / 1000;
      const score = (family: "GOAL" | "POINT" | "TWO_POINT" | "WIDE", tile: string, distance: number, y: number) => {
        add({ family, tile, row: ball!, half: h, clock, nx: attackX(distance), ny: y, player: player(ball!) });
        nextOwner = other(ball!);
        ball = null;
      };
      switch (a.kind) {
        case "turnover":
          ball = other(ball);
          // The current capture screen tags OUR player on both turnover rows.
          add({ family: "TURNOVER", tile: turnoverMethods[a.pick % 5], row: ball, half: h, clock, nx, ny, player: player("FOR") });
          break;
        case "goal": score("GOAL", "Play", inside, ny); break;
        case "point": score("POINT", "Play", inside, ny); break;
        case "two": score("TWO_POINT", "Play", outside, ny); break;
        case "wide": score("WIDE", "Play", inside, ny); break;
        case "two45":
          add({ family: "FORTY_FIVE", tile: "Won", row: ball, owner: ball, half: h, clock, nx: attackX(45 / 145), ny: 0.5, player: player(ball) });
          clock += 5 + (a.pick % 20);
          score("TWO_POINT", "45", 45 / 145, 0.5);
          break;
        case "miss":
          add({ family: "SHOT", tile: missTiles[a.pick % 3], row: ball, half: h, clock, nx: attackX(inside), ny, player: player(ball) });
          break;
        case "free": {
          const to: Side = a.flag ? ball : other(ball);
          add({ family: "FREE", tile: to === "FOR" ? "Won" : "Conceded", row: to, half: h, clock, nx, ny, player: player(to) });
          ball = to;
          if (a.pick % 3 !== 0) {
            clock += 5 + (a.pick % 45);
            const f = (["POINT", "GOAL", "WIDE", "TWO_POINT"] as const)[a.pick % 4];
            score(f, "Free", f === "TWO_POINT" ? outside : inside, ny);
          }
          break;
        }
        case "card": {
          const team: Side = a.flag ? "FOR" : "OPP";
          add({ family: "DISCIPLINE", tile: cardTiles[a.pick % 3], row: team, half: h, clock, nx, ny, player: player(team) });
          break;
        }
        case "fortyFive":
          add({ family: "FORTY_FIVE", tile: "Won", row: ball, owner: ball, half: h, clock, nx: attackX(45 / 145), ny, player: player(ball) });
          break;
        case "sideline":
          add({ family: "SIDELINE", tile: "Won", row: ball, owner: ball, half: h, clock, nx, ny, player: player(ball) });
          break;
      }
    }
  }
  return {
    matchId: "mirror-synthetic", title: "Synthetic A v Synthetic B", sport: "football",
    homeTeam: "Synthetic A", awayTeam: "Synthetic B", attackDirection: input.attackDirection, halfDurationMinutes: 30,
    squads: Object.fromEntries(sides.map(s => [s, Array.from({ length: 15 }, (_, i) => ({ number: i + 1, name: `Synthetic ${s === "FOR" ? "A" : "B"}${i + 1}` }))])) as Fixture["squads"],
    steps, reviewOps: [],
  };
}

/** The same match seen with the two teams' labels exchanged. */
export function mirrorFixture(f: Fixture): Fixture {
  return {
    ...f, homeTeam: f.awayTeam, awayTeam: f.homeTeam,
    attackDirection: f.attackDirection === "right" ? "left" : "right",
    squads: { FOR: f.squads.OPP, OPP: f.squads.FOR },
    steps: f.steps.map(({ ev }) => ({
      op: "tag" as const,
      ev: {
        ...ev, row: other(ev.row),
        ...(ev.owner ? { owner: other(ev.owner) } : {}),
        ...(ev.family === "FREE" ? { tile: ev.tile === "Won" ? "Conceded" : "Won" } : {}),
        player: ev.player ? { ...ev.player, team: other(ev.player.team) } : null,
      },
    })),
  };
}

export function validateFixture(f: Fixture): void {
  const ids = new Set<string>();
  for (const h of [1, 2]) {
    let ball: Side | null = null, nextOwner: Side | null = null, last = -1;
    for (const { ev: e } of f.steps.filter(s => s.ev.half === h)) {
      if (ids.has(e.id) || !Number.isInteger(e.clock) || e.clock <= last || e.clock >= 1800 || e.nx < 0 || e.nx > 1 || e.ny < 0 || e.ny > 1)
        throw Error("Invalid generated coordinates, ids or clock");
      ids.add(e.id); last = e.clock;
      // `ball` is unknown (null) after a score or wide, and stays so if the restart was not tapped.
      if (e.family === "RESTART") {
        if (ball !== null || !e.owner || (nextOwner !== null && nextOwner !== e.owner)) throw Error("Invalid restart sequence");
        ball = e.row; nextOwner = null;
      } else if (e.family === "TURNOVER") {
        if (ball !== null && e.row !== other(ball)) throw Error("Turnover does not change ball holder");
        ball = e.row; nextOwner = null;
      } else if (e.family === "FREE") {
        ball = e.row; nextOwner = null;
      } else if (e.family === "DISCIPLINE") {
        continue;
      } else if (e.family === "GOAL" || e.family === "POINT" || e.family === "TWO_POINT" || e.family === "WIDE" || e.family === "SHOT") {
        if (ball !== null && ball !== e.row) throw Error("Shot by non-possessing team");
        if (e.family === "SHOT") { ball = e.row; nextOwner = null; } else { nextOwner = other(e.row); ball = null; }
      } else {
        if (ball !== null && ball !== e.row) throw Error("Award to non-possessing team");
        ball = e.row; nextOwner = null;
      }
    }
  }
}
