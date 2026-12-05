// Independent hand ledger (my own code, no reference.mjs, no src/): core statistics straight from the authored taps.
import { readFileSync, writeFileSync } from "node:fs";
export function hand(fx) {
  const tags = fx.steps.filter((s) => s.op === "tag" && !s.ev.erroneous).map((s) => s.ev);
  const val = (e) => (e.family === "GOAL" ? 3 : e.family === "TWO_POINT" ? 2 : e.family === "POINT" ? 1 : 0);
  const isScore = (e) => ["GOAL", "POINT", "TWO_POINT"].includes(e.family);
  const T = {};
  for (const team of ["FOR", "OPP"]) for (const scope of ["FULL", "H1", "H2"]) {
    const ev = tags.filter((e) => scope === "FULL" || e.half === (scope === "H1" ? 1 : 2));
    const mine = ev.filter((e) => e.row === team);
    const sc = mine.filter(isScore);
    const goals = sc.filter((e) => e.family === "GOAL").length;
    const ones = sc.filter((e) => e.family === "POINT").length, twos = sc.filter((e) => e.family === "TWO_POINT").length;
    const pv = ones + 2 * twos;
    const wides = mine.filter((e) => e.family === "WIDE").length;
    const shots = mine.filter((e) => e.family === "SHOT");
    const placedSc = sc.filter((e) => ["Free", "Penalty", "Mark", "45"].includes(e.tile)).length;
    const placedW = mine.filter((e) => e.family === "WIDE" && ["Free", "Penalty", "Mark", "45"].includes(e.tile)).length;
    const att = sc.length + wides + shots.length;
    const rs = ev.filter((e) => e.family === "RESTART");
    const own = rs.filter((e) => e.owner === team);
    const opp = rs.filter((e) => e.owner !== team);
    T[`${team}.${scope}`] = {
      score: `${goals}-${String(pv).padStart(2, "0")}`, total: goals * 3 + pv, goals, ones, twos, scoresCount: sc.length,
      wides, shortShots: shots.filter((e) => e.tile === "Short").length, blockSave: shots.filter((e) => e.tile === "Block/Save").length, post: shots.filter((e) => e.tile === "Post").length,
      attempts: att, convPct: att ? Math.round((sc.length / att) * 100) : null,
      placedScored: placedSc, placedMissed: placedW, openPlayScored: sc.length - placedSc, openPlayWides: wides - placedW,
      ownKO: own.length, ownKORetained: own.filter((e) => e.row === team).length, ownKOLost: own.filter((e) => e.row !== team).length,
      oppKO: opp.length, oppKOWon: opp.filter((e) => e.row === team).length, oppKOLost: opp.filter((e) => e.row !== team).length,
      toWon: ev.filter((e) => e.family === "TURNOVER" && e.row === team).length, toLost: ev.filter((e) => e.family === "TURNOVER" && e.row !== team).length,
      freesWon: ev.filter((e) => e.family === "FREE" && (team === "FOR" ? e.tile === "Won" : e.tile === "Conceded")).length,
      freesConceded: ev.filter((e) => e.family === "FREE" && (team === "FOR" ? e.tile === "Conceded" : e.tile === "Won")).length,
      f45Won: mine.filter((e) => e.family === "FORTY_FIVE").length, sidelinesWon: mine.filter((e) => e.family === "SIDELINE").length,
      yellow: mine.filter((e) => e.family === "DISCIPLINE" && e.tile === "Yellow").length, sinBin: mine.filter((e) => e.family === "DISCIPLINE" && e.tile === "Sin Bin").length, red: mine.filter((e) => e.family === "DISCIPLINE" && e.tile === "Red").length,
    };
  }
  // players: scores credited (goals, ones, twos) per player
  const players = {};
  for (const e of tags) if (e.player) {
    const k = `${e.player.team} #${e.player.number}`;
    const p = (players[k] ??= { actions: 0, goals: 0, ones: 0, twos: 0, wides: 0, shots: 0, kickoutsWon: 0, kickoutsLost: 0 });
    p.actions++;
    if (e.family === "GOAL") p.goals++; if (e.family === "POINT") p.ones++; if (e.family === "TWO_POINT") p.twos++;
    if (e.family === "WIDE") p.wides++; if (e.family === "SHOT") p.shots++;
  }
  return { id: fx.matchId, events: tags.length, undone: fx.steps.filter((s) => s.op === "tag" && s.ev.erroneous).length, T, players };
}
if (process.argv[2]) { const fx = JSON.parse(readFileSync(process.argv[2], "utf8")); const h = hand(fx); console.log(h.id, "events", h.events, "undone", h.undone); for (const t of ["FOR.FULL","OPP.FULL","FOR.H1","OPP.H1"]) { const x=h.T[t]; console.log(t, x.score, `(${x.total})`, "goals",x.goals,"ones",x.ones,"twos",x.twos,"wides",x.wides,"shots",x.shortShots+x.blockSave+x.post,"conv",x.convPct+"%","ownKO",x.ownKORetained+"/"+x.ownKO,"oppKO",x.oppKOWon+"/"+x.oppKO,"TO",x.toWon+"/"+x.toLost); } }
