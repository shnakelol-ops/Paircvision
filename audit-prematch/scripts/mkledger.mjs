import { readFileSync, writeFileSync } from "node:fs";
const lab = process.argv[2];
const { buildLedger } = await import(`${lab}/scripts/reference.mjs`);
const { authoritativeLedger } = await import(`${lab}/scripts/reference-kickout-phase.mjs`);
for (const id of process.argv.slice(3)) {
  const fx = JSON.parse(readFileSync(`${lab}/fixtures/match-${id}.json`, "utf8"));
  const orig = buildLedger(fx);
  const { ledger } = authoritativeLedger(fx, orig);
  writeFileSync(`${lab}/expected-authoritative/ledger-${id}.json`, JSON.stringify(ledger, null, 1));
  writeFileSync(`${lab}/expected/ledger-${id}.json`, JSON.stringify(orig, null, 1));
  console.log(id, ledger.eventCounts, ledger.FULL.FOR.score.text, ledger.FULL.OPP.score.text);
}
