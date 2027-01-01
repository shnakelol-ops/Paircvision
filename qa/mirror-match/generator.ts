import * as fc from "fast-check";

export const sides = ["FOR", "OPP"] as const;
export type Side = typeof sides[number];
export const other = (side: Side): Side => side === "FOR" ? "OPP" : "FOR";
const restartMethods = ["Clean", "Break", "Foul"] as const;
const turnoverMethods = ["Tackle", "Interception", "HP Error", "KP Error", "Overcarried"] as const;
const finishOptions = ["GOAL", "POINT", "TWO_POINT", "TWO_POINT_45", "WIDE"] as const;
const phase = fc.record({
  retain: fc.boolean(),
  restartMethod: fc.constantFrom(...restartMethods),
  turnovers: fc.array(fc.constantFrom(...turnoverMethods), { maxLength: 3 }),
  finish: fc.constantFrom(...finishOptions),
  lateral: fc.integer({ min: 20, max: 80 }),
});
export const matchArb = fc.record({
  attackDirection: fc.constantFrom("right" as const, "left" as const),
  firstOwner: fc.constantFrom(...sides),
  secondOwner: fc.constantFrom(...sides),
  first: fc.array(phase, { maxLength: 9 }),
  second: fc.array(phase, { maxLength: 9 }),
});
// MatchCaseInput is inferred from the arbitrary: no production types in the generator.
export type MatchCaseInput = typeof matchArb extends fc.Arbitrary<infer T> ? T : never;
export type Tap = {
  id: string; family: "RESTART" | "TURNOVER" | "GOAL" | "POINT" | "TWO_POINT" | "WIDE" | "FORTY_FIVE";
  row: Side; owner?: Side; tile: string; half: 1 | 2; clock: number; nx: number; ny: number;
  player: null;
};
export type Fixture = {
  matchId: string; title: string; sport: "football"; homeTeam: string; awayTeam: string;
  attackDirection: "right" | "left"; halfDurationMinutes: 30;
  squads: Record<Side, {number:number; name:string}[]>; steps: {op:"tag"; ev:Tap}[];
  reviewOps: [];
};
export function fixtureOf(input: MatchCaseInput): Fixture {
  const steps: Fixture["steps"] = [];
  const add = (e: Omit<Tap, "id" | "player">) =>
    steps.push({ op: "tag", ev: { ...e, id: `synthetic-${steps.length+1}`, player: null } });
  for (const half of [1, 2] as const) {
    let owner = half === 1 ? input.firstOwner : input.secondOwner;
    const phases = half === 1 ? input.first : input.second;
    const goalRight = (team: Side) => (team === "FOR") === ((input.attackDirection === "right") === (half === 1));
    for (const [i, p] of phases.entries()) {
      // Start a recorded kickout phase; every subsequent kickout follows a score or wide.
      // All turnovers alternate true possession, and each finish belongs to the ball holder.
      const clock = 70 + i * 180;
      const ny = p.lateral / 100;
      let ball = p.retain ? owner : other(owner);
      add({ family: "RESTART", tile: p.restartMethod, row: ball, owner, half, clock,
        nx: goalRight(owner) ? .22 : .78, ny });
      for (const [j, method] of p.turnovers.entries()) {
        ball = other(ball);
        add({ family: "TURNOVER", tile: method, row: ball, half, clock: clock+10+j*10, nx: .5, ny });
      }
      const towardRight = goalRight(ball);
      if (p.finish === "TWO_POINT_45")
        add({family:"FORTY_FIVE", tile:"Won", row:ball, owner:ball, half, clock:clock+40, nx:towardRight ? 1-45/145 : 45/145, ny:.5});
      const family = p.finish === "TWO_POINT_45" ? "TWO_POINT" : p.finish;
      // Two-point play attempt is outside the 40m arc. 45 is at the 45m line.
      const distance = p.finish === "TWO_POINT_45" ? 45/145 : family === "TWO_POINT" ? .40 : family === "GOAL" ? .09 : .17;
      add({family, tile:p.finish === "TWO_POINT_45" ? "45" : "Play", row:ball, half, clock:clock+50, nx:towardRight ? 1-distance:distance, ny:p.finish==="TWO_POINT_45"?.5:ny});
      owner = other(ball);
    }
  }
  return {
    matchId:"mirror-synthetic", title:"Synthetic A v Synthetic B", sport:"football",
    homeTeam:"Synthetic A", awayTeam:"Synthetic B", attackDirection:input.attackDirection,
    halfDurationMinutes:30,
    squads:Object.fromEntries(sides.map(s=>[s,Array.from({length:15},(_,i)=>({number:i+1,name:`Synthetic ${s} ${i+1}`}))])) as Fixture["squads"],
    steps, reviewOps:[],
  };
}
export function mirrorFixture(f: Fixture): Fixture {
  return {...f, homeTeam:f.awayTeam, awayTeam:f.homeTeam,
    attackDirection:f.attackDirection==="right"?"left":"right",
    squads:{FOR:f.squads.OPP,OPP:f.squads.FOR},
    steps:f.steps.map(({ev})=>({op:"tag",ev:{...ev,row:other(ev.row),...(ev.owner?{owner:other(ev.owner)}:{})}}))};
}
export function validateFixture(f: Fixture): void {
  const ids = new Set<string>();
  for (const half of [1,2]) {
    let ball:Side|null=null, nextOwner:Side|null=null, last=-1;
    for (const {ev:e} of f.steps.filter(s=>s.ev.half===half)) {
      if(ids.has(e.id)||!Number.isInteger(e.clock)||e.clock<=last||e.clock>=1800||e.nx<0||e.nx>1||e.ny<0||e.ny>1) throw Error("Invalid generated coordinates, ids or clock");
      ids.add(e.id); last=e.clock;
      if(e.family==="RESTART") {
        if(ball!==null||!e.owner||(nextOwner!==null&&nextOwner!==e.owner)) throw Error("Invalid restart sequence");
        ball=e.row;
      } else if(e.family==="TURNOVER") {
        if(ball===null||e.row!==other(ball)) throw Error("Turnover does not change ball holder");
        ball=e.row;
      } else if(e.family==="FORTY_FIVE") {
        if(ball!==e.row||e.owner!==e.row) throw Error("Invalid 45 award");
      } else {
        if(ball!==e.row) throw Error("Shot by non-possessing team");
        nextOwner=other(ball); ball=null;
      }
    }
    if(ball!==null) throw Error("Incomplete generated kickout phase");
  }
}
