// PROPOSED list of failures already understood. NOTHING HERE IS ACCEPTED until the
// founder sets `approvedBy`. Each entry matches one exact wrong behaviour: the same
// check failing with any other value is reported as an unexpected failure.
import type { Check } from "./properties";

export type Category = "known-defect" | "contract-conflict" | "schema-limitation" | "robustness";
export type Known = {
  ref: string; category: Category; title: string; approvedBy: string | null;
  ids: RegExp; matches: (c: Check) => boolean;
};
const j = (v: unknown) => JSON.stringify(v);
const pct = (v: unknown) => Number(String(v).replace("%", ""));

export const known: Known[] = [
  { ref: "D1", category: "known-defect", approvedBy: null, title: "Older matches: turnover damage shows 0",
    ids: /^(legacy-v2(-noowner)?\.pdf\.damageConceded|surface\.legacy-v2(-noowner)?\.turnoverPage\.damage(Score|Shot))$/, matches: c => c.actual === "0" },
  { ref: "D1", category: "known-defect", approvedBy: null, title: "Older matches: chain page cannot show home damage",
    ids: /^surface\.legacy-v2(-noowner)?\.turnoverChain\.damage\.home$/, matches: c => j(c.actual) === j(["—", "—"]) },
  { ref: "D2", category: "known-defect", approvedBy: null, title: "Older matches: zone page loses opposition gains",
    ids: /^surface\.legacy-v2(-noowner)?\.zone\.oppositionGains$/, matches: c => c.actual === 0 },
  { ref: "D3", category: "known-defect", approvedBy: null, title: "0% shown where there is nothing to divide by (restart share)",
    ids: /(shareCard\.restartShareLabel|intelligence\.restartShare)$/,
    matches: c => {
      const e = ([] as unknown[]).concat(c.expected), a = ([] as unknown[]).concat(c.actual);
      return a.length === e.length && e.includes("—") && a.includes("0%") && a.every((v, i) => v === e[i] || (v === "0%" && e[i] === "—"));
    } },
  { ref: "D3", category: "known-defect", approvedBy: null, title: "0% shown where there is nothing to divide by (origin rates)",
    ids: /\.intelligence\.(winsToScore|lossesToScore|turnoverWinsToScore|turnoverLossesToScore)$/, matches: c => c.expected === "—" && c.actual === "0%" },
  { ref: "D3", category: "known-defect", approvedBy: null, title: "0% shown where there is nothing to divide by (turnover, conversion and target figures)",
    ids: /^surface\.current\.zero\./, matches: c => (c.expected === "—" && c.actual === "0%") || (c.expected === null && c.actual === 0) },
  { ref: "N1", category: "known-defect", approvedBy: null, title: "Turnover Chain page has no Overcarried row, so its method rows can total less than the turnovers won",
    ids: /^surface\.current\.turnoverChain\.methodsTotal$/, matches: c => Number(c.actual) < Number(c.expected) },
  { ref: "D4", category: "known-defect", approvedBy: null, title: "Away restart share is 100 minus home, so it can be 1 point out",
    ids: /\.intelligence\.restartShare$/,
    matches: c => {
      const e = c.expected as string[], a = c.actual as string[];
      return e[0] === a[0] && e[1] !== "—" && pct(a[1]) === 100 - pct(a[0]) && pct(e[1]) === pct(a[1]) + 1;
    } },
  { ref: "C1", category: "contract-conflict", approvedBy: null, title: "Chain page shows — for away damage although the facts are recorded",
    ids: /\.turnoverChain\.damage\.away$/, matches: c => j(c.actual) === j(["—", "—"]) },
  { ref: "C2", category: "contract-conflict", approvedBy: null, title: "'Overcarried / Stripped' means errors made on one page and errors forced on another",
    ids: /\.crossPage\.overcarriedLabel$/, matches: () => true },
  { ref: "C3", category: "contract-conflict", approvedBy: null, title: "Restart-origin score: app counts the unbroken possession, reference counts any score within 90 s",
    ids: /\.restartOrigin\.referenceDefinition$/,
    matches: c => { const e = c.expected as string[], a = c.actual as string[]; return a.every((v, i) => parseInt(v) <= parseInt(e[i])); } },
  { ref: "C4", category: "contract-conflict", approvedBy: null, title: "Rounded share pairs depend on which team is first",
    ids: /^mirror\.roundedShare$/,
    matches: c => (c.expected as number[]).every((v, i) => Math.abs(v - (c.actual as number[])[i]) <= 1) },
  { ref: "S1", category: "schema-limitation", approvedBy: null, title: "Untracked turnovers are indistinguishable from none",
    ids: /^unknown\.(turnovers|turnoverOutcome|quickTurnover)$/, matches: c => c.actual === "0" || c.actual === 0 },
  { ref: "H1", category: "robustness", approvedBy: null, title: "Live counter ignores a turnover shape Event Stats did not write with this meaning",
    ids: /^hypothetical\.live\.turnovers$/, matches: c => c.actual === 0 },
];
export const classify = (c: Check) => known.find(k => k.ids.test(c.id) && k.matches(c)) ?? null;
