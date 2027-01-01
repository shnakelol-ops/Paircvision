// Runs the application's own PDF and Share Card exports against the text-recording
// canvas, and returns the drawn pages. Only jsPDF (the file writer) is replaced.
import { pages, type Text } from "./canvas";
import { savedMatch } from "./capture";
import type { Fixture } from "./generator";
import type { LoggedMatchEvent } from "../../src/core/stats/saved-match";
import { exportReviewPdf, exportSnapshotPdf } from "../../src/stats/reviewPdfExport";
import { proTaggerMatchToPdfInput, proTaggerMatchToSnapshotInput } from "../../src/pro-tagger/pro-tagger-review-adapter";
import { buildStatsShareCardPng } from "../../src/stats/statsShareCard";
import { computeScoreSide } from "../../src/pro-tagger/pro-tagger-score";

export type Doc = Text[][];
const drain = () => pages.splice(0);

export async function fullReview(f: Fixture, events: readonly LoggedMatchEvent[]): Promise<Doc> {
  drain();
  await exportReviewPdf(proTaggerMatchToPdfInput(savedMatch(f, events) as never));
  return drain();
}
export async function snapshot(f: Fixture, events: readonly LoggedMatchEvent[]): Promise<Doc> {
  drain();
  await exportSnapshotPdf(proTaggerMatchToSnapshotInput(savedMatch(f, events) as never, "FULL_TIME_SNAPSHOT"));
  return drain();
}
export async function shareCard(f: Fixture, events: readonly LoggedMatchEvent[]): Promise<Doc> {
  drain();
  const file = await buildStatsShareCardPng({
    stageLabel: "Full Time", homeTeamName: f.homeTeam, awayTeamName: f.awayTeam, venueLabel: "Synthetic", clockLabel: "30:00",
    homeScore: computeScoreSide(events as never, "FOR"), awayScore: computeScoreSide(events as never, "OPP"),
    eventCount: events.length, events, sport: "gaelic",
  } as never);
  if (!file) throw Error("Share card not produced");
  return drain();
}

/** All drawn strings of every page with this title, in draw order. Missing page = error, never a silent skip. */
export function page(doc: Doc, title: string | RegExp): string[] {
  const hit = doc.filter(p => p.length && (typeof title === "string" ? p[0].t === title : title.test(p[0].t)));
  if (!hit.length) throw Error(`Drawn page missing: ${title}`);
  return hit.flatMap(p => p.map(x => x.t));
}
/** The string drawn immediately after the nth (0-based) occurrence of a label. */
export function after(texts: readonly string[], label: string, nth = 0): string {
  let seen = -1;
  for (let i = 0; i < texts.length - 1; i++) if (texts[i] === label && ++seen === nth) return texts[i + 1];
  throw Error(`Drawn label missing: ${label} #${nth}`);
}
/** First match of a pattern; returns the captured groups as numbers. */
export function nums(texts: readonly string[], pattern: RegExp, nth = 0): number[] {
  const hits = texts.map(t => t.match(pattern)).filter((m): m is RegExpMatchArray => m !== null);
  if (!hits[nth]) throw Error(`Drawn text missing: ${pattern} #${nth}`);
  return hits[nth].slice(1).map(Number);
}
