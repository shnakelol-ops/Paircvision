#!/usr/bin/env node
// Usage: node compare.mjs before.json after.json
// Exit 0 only when every comparison point is identical and at least MIN_POINTS were compared (a point that
// disappears from either side is a difference, so the 440 points — 244 original, 112 Outcomes, 84 Pack — are all required).
import { readFileSync } from "node:fs";

const MIN_POINTS = 440;
const [a, b] = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, "utf8")));
let same = 0;
const diff = [];
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
  for (const e of new Set([...Object.keys(a[k] ?? {}), ...Object.keys(b[k] ?? {})])) {
    if (JSON.stringify(a[k]?.[e]) === JSON.stringify(b[k]?.[e])) same++;
    else diff.push(`${k} :: ${e}`);
  }
}
console.log(`identical: ${same}   different: ${diff.length}   required: ${MIN_POINTS}`);
if (same + diff.length < MIN_POINTS) { console.log(`fewer than ${MIN_POINTS} comparison points`); process.exit(1); }
if (diff.length) { console.log(diff.slice(0, 20).join("\n")); process.exit(1); }
