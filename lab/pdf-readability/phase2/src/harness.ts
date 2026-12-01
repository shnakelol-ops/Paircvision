// harness.ts — Phase 2 trial harness entry (EXPERIMENT). Served by the Vite dev server.
import jsPDF from "jspdf";
import { proTaggerMatchToPdfInput } from "../../../../src/pro-tagger/pro-tagger-review-adapter";
import { collectPlayerStats, type PdfExportEvent } from "../../../../src/stats/reviewPdfExport";
import { normalizeEventsForReporting } from "../../../../src/stats/reporting/eventTagClassification";
import { FONTS, loadFonts, Page } from "./kit";
import { v1Table, v2Categorised, v3Cards, v4Dashboard, playerIndex, type Ctx } from "./players";
import { scoringBreakdown, swingTimeline, specimen, fontMetrics, type SwingInput } from "./pages";

type Out = { name: string; pages: { png: string; coverage: unknown[] }[]; pdf: string; ms: number; pdfBytes: number };

function toPdf(pages: Page[]): string {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  pages.forEach((p, i) => {
    if (i) pdf.addPage("a4", "landscape");
    pdf.addImage(p.canvas.toDataURL("image/jpeg", 0.88), "JPEG", 0, 0, 297, 210);  // same encoder settings as production
  });
  return pdf.output("datauristring").split(",")[1];
}

async function run(saved: any, opts: { font: string; swing?: SwingInput; variants: string[] }) {
  const t0 = performance.now();
  const fontTimes = await loadFonts(new URL("./fonts/", location.href));
  const fontMs = performance.now() - t0;
  const input = proTaggerMatchToPdfInput(saved);
  const events = normalizeEventsForReporting(input.events) as readonly PdfExportEvent[];
  const players = collectPlayerStats(events, input.homeSquadPlayers, input.awaySquadPlayers);
  const valid = events.filter((e) => !e.id.includes("-instant-score-"));
  const sport = input.sport ?? "gaelic";
  const mk = (font: string): Ctx => ({
    players, home: input.homeTeamName, away: input.awayTeamName,
    ko: sport === "hurling" || sport === "camogie" ? "Puckout" : "Kickout",
    attributionNote: valid.length > 0 && valid.some((e) => e.playerId == null && e.playerNumber == null),
    font: FONTS[font],
  });
  const builders: Record<string, () => Page[]> = {
    "v1-table-roboto": () => v1Table(mk("roboto"), "v1-table-roboto"),
    "v1-table": () => v1Table(mk(opts.font)),
    "v2-categorised": () => v2Categorised(mk(opts.font)),
    "v3-cards-4": () => v3Cards(mk(opts.font), 4),
    "v3-cards-6": () => v3Cards(mk(opts.font), 6),
    "v4-dashboard": () => v4Dashboard(mk(opts.font)),
    "scoring-breakdown": () => [scoringBreakdown(events, input.homeTeamName, input.awayTeamName, FONTS[opts.font])],
    "scoring-breakdown-roboto": () => [scoringBreakdown(events, input.homeTeamName, input.awayTeamName, FONTS.roboto)],
    "swing-timeline": () => (opts.swing ? [swingTimeline(opts.swing, FONTS[opts.font])] : []),
    "font-specimen": () => specimen(),
  };
  const outs: Out[] = [];
  for (const v of opts.variants) {
    const s = performance.now();
    const pages = builders[v]();
    const ms = performance.now() - s;
    const pdf = toPdf(pages);
    outs.push({ name: v, ms: Math.round(ms), pdf, pdfBytes: Math.round(pdf.length * 3 / 4),
      pages: pages.map((p) => ({ png: p.canvas.toDataURL("image/png"), coverage: p.coverage, truncations: p.truncations, texts: p.texts, sizes: p.sizes })) });
  }
  return { outs, fontMs: Math.round(fontMs), fontTimes, metrics: fontMetrics(), players: playerIndex(mk(opts.font)),
           attributionNote: mk(opts.font).attributionNote, team: { home: input.homeTeamName, away: input.awayTeamName } };
}
(window as any).pv2 = { run };
(window as any).pv2ready = true;
