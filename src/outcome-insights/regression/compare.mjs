#!/usr/bin/env node
// Usage: node compare.mjs before.json after.json
// Exit 0 only when every comparison point is identical. Prints the first differences otherwise.
import { readFileSync } from "node:fs";

const [a, b] = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, "utf8")));
let same = 0;
const added = [];
const diff = [];
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
  for (const e of new Set([...Object.keys(a[k] ?? {}), ...Object.keys(b[k] ?? {})])) {
    // New comparison points (Outcomes, Pack) exist only in "after"; they are reported, never counted as a regression.
    if (a[k]?.[e] === undefined && b[k]?.[e] !== undefined && (e.startsWith("outcomes|") || e.startsWith("pack|"))) { added.push(`${k} :: ${e}`); continue; }
    if (JSON.stringify(a[k]?.[e]) === JSON.stringify(b[k]?.[e])) same++;
    else diff.push(`${k} :: ${e}`);
  }
}
console.log(`identical: ${same}   different: ${diff.length}   added (new points): ${added.length}`);
if (diff.length) { console.log(diff.slice(0, 20).join("\n")); process.exit(1); }
