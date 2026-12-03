// harness.ts — Checkpoint 0 prototype harness (EXPERIMENT). Served by the Vite dev server of the
// repo copy; imports the production modules so every input is the one the export uses.
import jsPDF from "jspdf";
import { proTaggerMatchToPdfInput } from "../../../../src/pro-tagger/pro-tagger-review-adapter";
import { collectPlayerStats, deriveMatchSwingColumns, type PdfExportEvent } from "../../../../src/stats/reviewPdfExport";
import { normalizeEventsForReporting } from "../../../../src/stats/reporting/eventTagClassification";
import { buildMatchReport } from "../../../../src/stats/reporting/matchReport";
import { formatMatchClock } from "../../../../src/core/match/match-state-store";
import { resolvePlayerDisplayName } from "../../../../src/stats/player-display";
import { ensurePdfFonts } from "../../../../src/stats/pdf-a4/fonts";
import { LIGHT } from "../../../../src/stats/pdf-a4/palette";
import { intelligence, Pairs, playerCards, PPage, restartChain, timeline, turnoverChain, type Pair, type TLRow } from "./proto";
import { matchSummaryPortrait, pitchLandscape, pitchPortrait, restartChainPortrait, turnoverChainPortrait, type PitchPanel, type SummaryIn } from "./portrait";

// ── Timeline wording (presentation only; mirrors the Review screen's labels and CLAUDE.md terms) ──
const TYPE: Record<string, (ko: string, sport: string) => string> = {
  GOAL: () => "Goal", POINT: () => "Point", TWO_POINTER: () => "Two Pointer", FORTY_FIVE_TWO_POINT: () => "Two Pointer",
  FREE_SCORED: () => "Placed Scored", FREE_MISSED: () => "Placed Missed", WIDE: () => "Wide", SHOT: () => "Shot",
  KICKOUT_WON: (ko) => `${ko} Won`, KICKOUT_CONCEDED: (ko) => `${ko} Lost`,
  TURNOVER_WON: () => "Turnover Won", TURNOVER_LOST: () => "Turnover Lost",
  FREE_WON: () => "Free Won", FREE_CONCEDED: () => "Free Conceded",
  FORTY_FIVE_WON: (_k, s) => `${s === "hurling" || s === "camogie" ? "65" : "45"} Won`, FORTY_FIVE_CONCEDED: (_k, s) => `${s === "hurling" || s === "camogie" ? "65" : "45"} Lost`,
  SIDELINE_WON: () => "Sideline Won", SIDELINE_CONCEDED: () => "Sideline Lost",
  YELLOW_CARD: () => "Yellow Card", RED_CARD: () => "Red Card", SIN_BIN: () => "Sin Bin", BLACK_CARD: () => "Black Card",
};
const COLOUR: Record<string, string> = {   // CLAUDE.md canonical families
  GOAL: "#16a34a", POINT: "#4ade80", TWO_POINTER: "#fbbf24", FORTY_FIVE_TWO_POINT: "#fbbf24", FREE_SCORED: "#4ade80",
  FREE_MISSED: "#ef4444", WIDE: "#ef4444", SHOT: "#94a3b8",
  KICKOUT_WON: "#22d3ee", KICKOUT_CONCEDED: "#fb7185", TURNOVER_WON: "#a78bfa", TURNOVER_LOST: "#f97316",
};
const TAG: Record<string, string> = {
  TACKLE: "Tackle", INTERCEPTION: "Interception", "HP ERROR": "Hand-pass error", "KP ERROR": "Kick-pass error", OVERCARRIED: "Overcarried",
  CLEAN: "Clean", BREAK: "Break", FOUL: "Foul", PLAY: "From play", FREE: "Free", "45": "45", "65": "65", MARK: "Mark", PENALTY: "Penalty",
  "BLOCK/SAVE": "Blocked / saved", POST: "Hit the post", SHORT: "Dropped short",
  // Canonical report tags (Match Stats / Rapid Capture / legacy, and the report translation of Event
  // Stats tags). Shown once: a stored tag and its canonical alias give the same words.
  INTERCEPT: "Interception", SLACK_HAND_PASS: "Hand-pass error", SLACK_KICK_PASS: "Kick-pass error", STRIPPED: "Tackled",
  OPP_ERROR: "Opposition error", UNFORCED: "Unforced error", FORCED: "Forced", PRESS: "Press", SWARM: "Swarm",
  FOUL_WON: "Foul", FOUL_CONCEDED: "Foul", KICKED_DEAD: "Kicked dead", BLOCK_SAVE: "Blocked / saved", BLOCKED: "Blocked / saved", FORTY_FIVE: "45",
  SOURCE_PLAY: "From play", SOURCE_FREE: "Free", SOURCE_MARK: "Mark", SOURCE_45: "45", SOURCE_PENALTY: "Penalty",
};
/** Plain-English fallback for any kind without a wording above (never an internal identifier). */
const plain = (k: string) => k.toLowerCase().split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
const QUIET = new Set(["WON", "CONCEDED", "YELLOW", "RED", "SIN BIN"]);
const MID: Record<number, number> = { 1: 300, 2: 900, 3: 1500, 4: 300, 5: 900, 6: 1500 };   // chain-engine SEGMENT_MIDPOINTS

/** Chain-engine ordering: period offset + match clock, synthetic segment clock when missing; stable. */
function engineClock(e: PdfExportEvent): { clock: number; real: boolean } {
  const raw = e.matchClockSeconds;
  const base = e.period === "2H" ? 3600 : 0;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return { clock: base + raw, real: true };
  return { clock: base + (MID[Number(e.segment)] ?? 300), real: false };
}

type Out = { name: string; pages: { png: string; texts: unknown[]; meta?: unknown[]; w: number; h: number }[]; pdf: string; ms: number; encMs?: number; pdfBytes?: number };
function toPdf(pages: PPage[]): string {
  const first = pages[0]; const portrait = first.W < first.H;
  const pdf = new jsPDF({ orientation: portrait ? "portrait" : "landscape", unit: "mm", format: "a4" });
  pages.forEach((p, i) => {
    const pt = p.W < p.H;
    if (i) pdf.addPage("a4", pt ? "portrait" : "landscape");
    pdf.addImage(p.canvas.toDataURL("image/jpeg", 0.88), "JPEG", 0, 0, pt ? 210 : 297, pt ? 297 : 210);
  });
  return pdf.output("datauristring").split(",")[1];
}

/** Production pitch rectangles on the rendered Shot Pitch Maps page: dark-green runs on two scan lines. */
function findPitches(img: HTMLImageElement): { x: number; y: number; w: number; h: number }[] {
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const green = (x: number, y: number) => { const i = (y * c.width + x) * 4; return d[i + 1] > d[i] + 12 && d[i + 1] > d[i + 2] && d[i] < 90; };
  const runsAt = (y: number) => { const out: [number, number][] = []; let s = -1;
    for (let x = 0; x < c.width; x++) { const gr = green(x, y); if (gr && s < 0) s = x; if ((!gr || x === c.width - 1) && s >= 0) { if (x - s > 300) out.push([s, x - 1]); s = -1; } } return out; };
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  // scan down for the two pitch rows
  let y = 100;
  while (y < c.height && rects.length < 4) {
    const r = runsAt(y);
    if (r.length === 2) {
      // x: left margin of the pitch area, clear of the touchline
      const cx = r[0][0] + 5; let y0 = y; while (y0 > 0 && green(cx, y0 - 1)) y0--; let y1 = y; while (y1 < c.height - 1 && green(cx, y1 + 1)) y1++;
      // include the outer white line band: extend to the panel edge (strip colour differs), keep runs as measured
      for (const [a, b] of r) rects.push({ x: a, y: y0, w: b - a + 1, h: y1 - y0 + 1 });
      y = y1 + 20;
    } else y += 4;
  }
  return rects;
}
const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

async function run(saved: any, opts: { pairs: Record<string, Pair[]>; insights: string[]; notes: string[]; sentences: string[]; compare: { metric: string; a: string; b: string }[]; legend: string[]; variants: string[];
  summary?: SummaryIn; pitchPng?: string; pitchTitles?: { title: string; count: string }[]; pitchEvents?: string }) {
  await ensurePdfFonts();
  const input = proTaggerMatchToPdfInput(saved);
  const events = normalizeEventsForReporting(input.events) as readonly PdfExportEvent[];
  const home = input.homeTeamName, away = input.awayTeamName;
  const sport = (input.sport ?? "gaelic") as string;
  const ko = sport === "hurling" || sport === "camogie" ? "Puckout" : "Kickout";
  const players = collectPlayerStats(events, input.homeSquadPlayers, input.awaySquadPlayers);
  const report = buildMatchReport({ events, homeTeam: home, awayTeam: away });
  const valid = events.filter((e) => !e.id.includes("-instant-score-"));
  const attributionNote = valid.length > 0 && valid.some((e) => e.playerId == null && e.playerNumber == null);
  const cctx = { players, home, away, ko, attributionNote };

  // Timeline rows: every valid event once, engine order; swing items interleaved at their clock.
  const ordered = valid.map((e, i) => ({ e, i, ...engineClock(e) })).sort((a, b) => a.clock - b.clock || a.i - b.i);
  const who = (e: PdfExportEvent) => {
    if (e.playerId == null && e.playerNumber == null) return "";
    const ps = players.find((p) => p.teamSide === e.teamSide && ((e.playerId != null && p.id === e.playerId) || (e.playerNumber != null && p.number === e.playerNumber)));
    const num = e.playerNumber != null ? `#${e.playerNumber}` : ps?.number != null ? `#${ps.number}` : "";
    const name = ps ? resolvePlayerDisplayName(ps.name, ps.number) : num;
    return name && name !== num ? `${num} ${name}`.trim() : num;
  };
  const evRows: (TLRow & { order: number })[] = ordered.map(({ e, clock, real }) => {
    const tags = [...new Set((e.tags ?? []).filter((t) => !QUIET.has(t) && !t.startsWith("_") && TAG[t] !== undefined).map((t) => TAG[t]))];
    const ownerSide = (e as any).restartOwner as "FOR" | "OPP" | undefined;
    if ((e.kind === "KICKOUT_WON" || e.kind === "KICKOUT_CONCEDED") && ownerSide) tags.push(`${ownerSide === "FOR" ? home : away} ${ko.toLowerCase()}`);
    const team = e.teamSide === "FOR" ? home : away;
    return {
      k: "event", period: e.period === "2H" ? "2H" : "1H", clock: real ? formatMatchClock(e.matchClockSeconds as number) : null,
      team, side: e.teamSide, type: (TYPE[e.kind]?.(ko, sport)) ?? plain(e.kind), colour: COLOUR[e.kind] ?? "#94a3b8",
      player: who(e) || "No player recorded", detail: tags.join(" · "), id: e.id, order: clock,
    } as TLRow & { order: number };
  });
  const sw = deriveMatchSwingColumns(events, report, home, away, sport as any);
  const swTag = (k: string) => "SWING · " + (k === "SCORE_RUN" ? "SCORING RUN" : k === "KICKOUT_CLUSTER" ? `${ko.toUpperCase()} RUN` : k === "TURNOVER_CLUSTER" ? "TURNOVER RUN" : k === "LEAD_CHANGE" ? "LEAD CHANGE" : "EQUALISED");
  const swRows = [...sw.col1Items, ...sw.col2Items].map((s) => ({ k: "swing", period: s.period, clock: s.sublabel, text: s.label, tag: swTag(s.kind), side: s.teamSide, order: s.clockOrder + 0.5 }) as TLRow & { order: number });
  const tl = [...evRows, ...swRows].sort((a, b) => a.order - b.order);   // stable: swing after events at the same clock
  const footer = `${valid.length} recorded events  ·  times are the match clock (mm:ss in each half), not video time  ·  amber rows are swing observations, not extra events`;
  const hiddenTags = [...new Set(valid.flatMap((e) => (e.tags ?? []).filter((t) => !QUIET.has(t) && TAG[t] === undefined)))];
  const fracClocks = valid.filter((e) => typeof e.matchClockSeconds === "number" && !Number.isInteger(e.matchClockSeconds)).length;
  const pitchImg = opts.pitchPng ? await loadImg(opts.pitchPng) : null;
  const pitchRects = pitchImg ? findPitches(pitchImg) : [];
  const accents = [LIGHT.home, LIGHT.away, LIGHT.home, LIGHT.away];
  const panels: PitchPanel[] = pitchRects.map((r, i) => ({ title: opts.pitchTitles?.[i]?.title ?? "", count: opts.pitchTitles?.[i]?.count ?? "", src: r, accent: accents[i] }));

  const builders: Record<string, () => PPage[]> = {
    "cards-4": () => playerCards(cctx, 4, true),
    "cards-4-full": () => playerCards(cctx, 4, false),
    "cards-6": () => playerCards(cctx, 6, true),
    "timeline": () => timeline(tl, { home, away, orient: "landscape", footer }),
    "timeline-portrait": () => timeline(tl, { home, away, orient: "portrait", footer }),
    "turnover-chain": () => turnoverChain(new Pairs(opts.pairs.turnover ?? []), home, away, opts.insights),
    "restart-chain": () => restartChain(new Pairs(opts.pairs.restart ?? []), home, away, ko, opts.notes),
    "intelligence": () => intelligence(new Pairs(opts.pairs.intel ?? []), home, away, opts.sentences, opts.compare, opts.legend),
    "p-summary": () => (opts.summary ? matchSummaryPortrait(opts.summary) : []),
    "p-cards": () => playerCards(cctx, 2, true),
    "p-timeline": () => timeline(tl, { home, away, orient: "portraitXL", footer }),
    "p-turnover": () => turnoverChainPortrait(new Pairs(opts.pairs.turnover ?? []), home, away, opts.insights),
    "p-restart": () => restartChainPortrait(new Pairs(opts.pairs.restart ?? []), home, away, ko, opts.notes),
    "p-pitch": () => (pitchImg ? pitchPortrait(pitchImg, panels, home, away, opts.pitchEvents ?? "") : []),
    "l-pitch": () => (pitchImg ? pitchLandscape(pitchImg, panels, home, away, opts.pitchEvents ?? "") : []),
  };
  const outs: Out[] = [];
  for (const v of opts.variants) {
    const s = performance.now();
    const pages = builders[v]();
    const ms = performance.now() - s;
    // Page numbers within this prototype set ("n / N").
    pages.forEach((p, i) => {
      p.rect(p.W - 260, 22, 216, 60, p.p.bg);
      p.rec = p.rec.filter((r) => r.t !== "0 / 0");
      p.text(`${i + 1} / ${pages.length}`, p.W - 44, 52, { px: 30, weight: 600, colour: p.p.ink2, align: "right" });
    });
    // Export cost per page as production pays it: JPEG 0.88 encode of the page canvas.
    const e0 = performance.now(); const pdf = pages.length ? toPdf(pages) : ""; const encMs = performance.now() - e0;
    outs.push({ name: v, ms: Math.round(ms), encMs: Math.round(encMs), pdfBytes: Math.round(pdf.length * 0.75), pdf,
      pages: pages.map((p) => ({ png: p.canvas.toDataURL("image/png"), texts: p.rec, meta: p.meta, w: p.canvas.width, h: p.canvas.height })) } as Out);
  }
  return {
    outs, home, away, sport, hiddenTags, fracClocks, pitchRects,
    players: players.map((p) => ({ side: p.teamSide, number: p.number, name: resolvePlayerDisplayName(p.name, p.number), actions: p.actions })),
    timeline: { events: evRows.map((r) => (r.k === "event" ? { id: r.id, period: r.period, clock: r.clock, type: r.type, team: r.team, player: r.player } : null)), validEvents: valid.length, validIds: valid.map((e) => e.id),
      swing: swRows.map((r) => (r.k === "swing" ? { clock: r.clock, text: r.text, tag: r.tag } : null)) },
  };
}
(window as any).cp0 = { run };
(window as any).cp0ready = true;
