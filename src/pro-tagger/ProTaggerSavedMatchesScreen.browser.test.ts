/**
 * Saved Matches — responsive geometry in a real browser (P0 regression).
 *
 * Seeds more matches than fit on screen (the case that squashed the cards and
 * clipped Review / Repair locations / Delete on Samsung phones), then measures
 * real layout at every phone width, landscape and desktop.
 */
import type { AddressInfo } from "node:net";
import { chromium, type Browser } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const KEY = "pitchflow_pro_tagger_matches_v1";
const COUNT = 10;

let server: ViteDevServer;
let browser: Browser;
let origin: string;

beforeAll(async () => {
  server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

const seed = Array.from({ length: COUNT }, (_, i) => ({
  id: `saved-${i}`,
  createdAt: Date.UTC(2026, 5, 1) + i * 86_400_000,
  homeTeamName: i % 2 ? "St Vincents Dublin Senior Football Club" : "Ballyboden",
  awayTeamName: "Na Fianna GAA Club Dublin",
  venue: "x", sport: "ladies_football", matchType: "championship", halfDurationMinutes: 30,
  scorelineSnapshot: "1-12 (15) v 0-09 (9)", eventCount: 0, events: [],
  homeSquad: {}, awaySquad: {}, homeSquadLiveState: [], awaySquadLiveState: [],
  restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600, firstHalfAttackingDirection: "right" },
}));

const VIEWPORTS = [
  { name: "320 portrait", width: 320, height: 640 },
  { name: "360 portrait", width: 360, height: 780 },
  { name: "375 portrait", width: 375, height: 812 },
  { name: "390 portrait", width: 390, height: 844 },
  { name: "412 portrait (Samsung)", width: 412, height: 915 },
  { name: "landscape 780x360", width: 780, height: 360 },
  { name: "desktop 1280x800", width: 1280, height: 800 },
];

describe("Saved Matches card layout in a real browser", () => {
  it.each(VIEWPORTS)("$name: no clipping, overlap or horizontal overflow; Review opens the right match", async ({ width, height }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 700, hasTouch: width < 700 });
    const page = await ctx.newPage();
    try {
      const raw = JSON.stringify(seed);
      await page.addInitScript(([k, v]) => { if (!window.localStorage.getItem(k)) window.localStorage.setItem(k, v); }, [KEY, raw] as const);
      await page.goto(`${origin}/pro-tagger`);
      await page.getByRole("button", { name: /Saved Matches/ }).click();
      await page.getByRole("button", { name: "Review match" }).first().waitFor();

      const report = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="saved-match-card"]'));
        const rect = (e: Element) => e.getBoundingClientRect();
        const list = cards[0]!.parentElement!;
        return {
          docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
          listOverflowX: list.scrollWidth - list.clientWidth,
          listScrolls: list.scrollHeight > list.clientHeight,
          cards: cards.map((c, i) => {
            const cr = rect(c);
            const buttons = Array.from(c.querySelectorAll<HTMLElement>("button")).map((b) => {
              const r = rect(b);
              return { label: b.getAttribute("aria-label"), top: r.top - cr.top, bottom: cr.bottom - r.bottom, left: r.left - cr.left, right: cr.right - r.right, w: r.width, h: r.height };
            });
            const main = c.firstElementChild as HTMLElement;
            const actions = c.lastElementChild as HTMLElement;
            const mr = rect(main), ar = rect(actions);
            return {
              i, clipped: c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1,
              mainClipped: main.scrollHeight > main.clientHeight + 1,
              buttons,
              overlap: !(mr.right <= ar.left + 0.5 || ar.right <= mr.left + 0.5 || mr.bottom <= ar.top + 0.5 || ar.bottom <= mr.top + 0.5),
              stackedBelow: ar.top >= mr.bottom - 0.5,
              cardH: cr.height,
            };
          }),
        };
      });

      expect(report.cards).toHaveLength(COUNT);
      expect(report.docOverflowX).toBeLessThanOrEqual(0);
      expect(report.listOverflowX).toBeLessThanOrEqual(0);
      // More matches than fit on screen → the list itself scrolls (cards are not squashed) on phones.
      if (height < 900 && width < 700) expect(report.listScrolls).toBe(true);
      for (const c of report.cards) {
        expect(c.clipped, `card ${c.i} clips content`).toBe(false);
        expect(c.mainClipped, `card ${c.i} match info clipped`).toBe(false);
        expect(c.overlap, `card ${c.i} text overlaps actions`).toBe(false);
        expect(c.buttons.map((b) => b.label)).toEqual([
          "Review match", "Repair mirrored Event Stats locations", "Delete match",
        ]);
        for (const b of c.buttons) {
          expect(b.top, `${b.label} cut off at top`).toBeGreaterThanOrEqual(-0.5);
          expect(b.bottom, `${b.label} cut off at bottom`).toBeGreaterThanOrEqual(-0.5);
          expect(b.left, `${b.label} cut off at left`).toBeGreaterThanOrEqual(-0.5);
          expect(b.right, `${b.label} cut off at right`).toBeGreaterThanOrEqual(-0.5);
          expect(b.h, `${b.label} touch height`).toBeGreaterThanOrEqual(43.5);
        }
        // ≤320px: actions move below the match information.
        if (width <= 320) expect(c.stackedBelow).toBe(true);
        else expect(c.stackedBelow).toBe(false);
      }

      // Every card is reachable by scrolling and its Review opens THAT match (Review screen heads with its teams).
      const last = page.getByRole("button", { name: "Review match" }).nth(COUNT - 1);
      await last.scrollIntoViewIfNeeded();
      await last.click();
      await page.getByText("St Vincents Dublin Senior Football Club").first().waitFor({ timeout: 10_000 });
      await page.getByText("Na Fianna GAA Club Dublin").first().waitFor({ timeout: 10_000 });
      // Review is read-only: stored data is byte-identical.
      expect(await page.evaluate((k) => window.localStorage.getItem(k), KEY)).toBe(raw);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
