import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let server: ViteDevServer;
let browser: Browser;
let origin: string;

beforeAll(async () => {
  server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
  // CI's Ubuntu runner includes Chrome. Local Chromium can be supplied explicitly.
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe("Tactical Slate PNG raster and sharing", () => {
  it.each([
    { width: 800, height: 360, dpr: 1 },
    { width: 360, height: 800, dpr: 1 },
    { width: 800, height: 360, dpr: 2 },
    { width: 360, height: 800, dpr: 2 },
    { width: 16, height: 12, dpr: 1 },
  ])("keeps all watermark pixels inside the $width × $height image at DPR $dpr", async ({ width, height, dpr }) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
    try {
      // A blank, same-origin document keeps the decoded glyph pixels distinguishable
      // from the pitch. The exporter itself runs in Chromium with real canvas codecs.
      await page.route(`${origin}/slate-png-test`, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
      await page.goto(`${origin}/slate-png-test`);
      await page.addScriptTag({
        type: "module",
        content: 'import * as png from "/src/features/quickboard/export/board-png-export.ts"; window.slatePng = png;',
      });
      await page.waitForFunction(() => "slatePng" in window);
      const result = await page.evaluate(async ({ width, height }) => {
        const { exportBoardSetupAsPng, BOARD_PNG_WATERMARK_COLOR } = (window as Window & {
          slatePng?: typeof import("../features/quickboard/export/board-png-export");
        }).slatePng!;
        const canvas = document.createElement("canvas");
        canvas.width = width * devicePixelRatio;
        canvas.height = height * devicePixelRatio;
        const w = canvas.width;
        const h = canvas.height;
        // The exporter creates its output with document.createElement("canvas").
        const surface = { exportImageCanvas: () => canvas } as Parameters<typeof exportBoardSetupAsPng>[0];
        const options = { boardBackground: "#000000", topDown: true };

        async function pixels(file: Blob) {
          const image = await createImageBitmap(file);
          const decoded = document.createElement("canvas");
          decoded.width = image.width;
          decoded.height = image.height;
          const ctx = decoded.getContext("2d")!;
          ctx.drawImage(image, 0, 0);
          image.close();
          return { width: decoded.width, height: decoded.height, data: ctx.getImageData(0, 0, decoded.width, decoded.height).data };
        }
        const primary = await pixels((await exportBoardSetupAsPng(surface, options))!);
        const originalToBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = (callback) => callback(null);
        let fallback;
        try {
          fallback = await pixels((await exportBoardSetupAsPng(surface, options))!);
        } finally {
          HTMLCanvasElement.prototype.toBlob = originalToBlob;
        }

        const goal = await pixels((await exportBoardSetupAsPng(surface, { ...options, topDown: false }))!);
        const previous = document.createElement("canvas");
        previous.width = w;
        previous.height = h;
        const ctx = previous.getContext("2d", { alpha: false })!;
        ctx.fillStyle = options.boardBackground;
        ctx.fillRect(0, 0, w, h);
        ctx.font = `600 ${Math.max(10, Math.round(h * 0.022))}px Inter, "Arial Narrow", Arial, sans-serif`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = BOARD_PNG_WATERMARK_COLOR;
        const oldPad = Math.round(h * 0.016);
        ctx.fillText("PáircVision", w - oldPad, h - oldPad);

        function bounds(data: Uint8ClampedArray) {
          let left = w, right = -1, top = h, bottom = -1;
          for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
              if (data[(y * w + x) * 4] === 0) continue;
              left = Math.min(left, x);
              right = Math.max(right, x);
              top = Math.min(top, y);
              bottom = Math.max(bottom, y);
            }
          }
          return { left, top, right: w - right - 1, bottom: h - bottom - 1 };
        }

        // A 16 × 12 image is narrower than the unscaled word. Render the
        // width-limited fit on a larger canvas and check the crop keeps every
        // ink pixel, then compare the real PNG to that reference.
        function tinyCanvasFit() {
          const padding = 4;
          const padded = document.createElement("canvas");
          padded.width = w + padding * 2;
          padded.height = h + padding * 2;
          const reference = padded.getContext("2d", { alpha: false })!;
          reference.fillStyle = options.boardBackground;
          reference.fillRect(0, 0, padded.width, padded.height);
          reference.font = ctx.font;
          reference.textAlign = "left";
          reference.textBaseline = "alphabetic";
          const ink = reference.measureText("PáircVision");
          const inkWidth = ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight;
          const scale = (w * 0.86) / inkWidth;
          const left = padding + w * 0.07;
          const bottom = padding + h * 0.95;
          reference.fillStyle = BOARD_PNG_WATERMARK_COLOR;
          reference.translate(left, bottom);
          reference.scale(scale, scale);
          reference.fillText("PáircVision", ink.actualBoundingBoxLeft, -ink.actualBoundingBoxDescent);
          const all = reference.getImageData(0, 0, padded.width, padded.height).data;
          const crop = reference.getImageData(padding, padding, w, h).data;
          const inkPixels = (data: Uint8ClampedArray) => data.filter((value, i) => i % 4 === 0 && value > 0).length;
          return {
            inkWidth,
            fullWordFits: inkPixels(all) > 0 && inkPixels(all) === inkPixels(crop),
            matchesReference: crop.every((byte, i) => byte === primary.data[i]),
          };
        }

        return {
          tinyFit: w === 16 && h === 12 ? tinyCanvasFit() : null,
          dimensions: [primary.width, primary.height, fallback.width, fallback.height],
          after: bounds(primary.data),
          before: bounds(goal.data),
          equalEncoders: primary.data.every((byte, i) => byte === fallback.data[i]),
          goalUnchanged: ctx.getImageData(0, 0, w, h).data.every((byte, i) => byte === goal.data[i]),
        };
      }, { width, height });
      const w = width * dpr;
      const h = height * dpr;
      expect(result.dimensions).toEqual([w, h, w, h]);
      expect(result.after.left + result.after.right).toBeLessThan(w);
      expect(result.after.top + result.after.bottom).toBeLessThan(h);
      for (const edge of ["left", "right"] as const) {
        expect(result.after[edge]).toBeGreaterThanOrEqual(Math.floor(w * 0.07) - 1);
      }
      // The glyph bounds sit on the 7% right-hand inset, not further in.
      expect(result.after.right).toBeLessThanOrEqual(Math.ceil(w * 0.07) + 1);
      for (const edge of ["top", "bottom"] as const) {
        expect(result.after[edge]).toBeGreaterThanOrEqual(Math.floor(h * 0.05) - 1);
      }
      if (result.tinyFit) {
        expect(result.tinyFit.inkWidth).toBeGreaterThan(w);
        expect(result.tinyFit.fullWordFits).toBe(true);
        expect(result.tinyFit.matchesReference).toBe(true);
      } else {
        expect(result.after.right).toBeGreaterThanOrEqual(result.before.right);
        expect(result.after.bottom).toBeGreaterThan(result.before.bottom);
      }
      expect(result.equalEncoders).toBe(true);
      expect(result.goalUnchanged).toBe(true);
      console.info(`PNG ${w}×${h} right/bottom pixels: ${result.before.right}/${result.before.bottom} → ${result.after.right}/${result.after.bottom}`);
    } finally {
      await page.close();
    }
  }, 30_000);

  it("shares the same PNG bytes that Save Image downloads from the real Slate", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    try {
      await page.addInitScript(() => {
        localStorage.setItem("flowlabs_quick_share_onboarding_seen", "true");
        Object.defineProperty(navigator, "canShare", { value: () => true });
        Object.defineProperty(navigator, "share", {
          value: async ({ files }: ShareData) => {
            const bytes = Array.from(new Uint8Array(await files![0].arrayBuffer()));
            Object.assign(window, { sharedSlatePng: bytes });
            // A cancelled native share leaves the sheet open for Save Image.
            throw new DOMException("Test share cancelled", "AbortError");
          },
        });
      });
      page.setDefaultTimeout(20_000);
      await page.goto(`${origin}/vision-board`, { waitUntil: "domcontentloaded" });
      await page.locator("canvas").first().waitFor();
      await button(page, "Open actions").click();
      await button(page, "Share Board").click();
      await page.getByRole("button", { name: /Snapshot/ }).click();
      await page.getByRole("button", { name: /Share Image/ }).click();
      const shared = await (await page.waitForFunction(() => (
        window as Window & { sharedSlatePng?: number[] }
      ).sharedSlatePng)).jsonValue();
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: /Save Image/ }).click();
      const saved = await download;
      expect(saved.suggestedFilename()).toBe("paircvision-board.png");
      const bytes = await readFile(await saved.path());
      expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(bytes).toEqual(Buffer.from(shared!));
    } finally {
      await page.close();
    }
  }, 60_000);
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

const trainingRoute = "/vision-board/training";
const savedBoardsKey = "pitchflow_quickboard_boards_v1:training";
const activeDraftKey = "paircvision_board_active_draft_v1:training";
const player = { id: "B7", number: 7, team: "BLUE", teamColor: "blue", labelMode: "number", x: 25, y: 50 };
type TokenNode = {
  text?: string;
  children?: TokenNode[];
  getGlobalPosition: () => { x: number; y: number };
};

declare global {
  interface Window {
    __goalViewSlateTargets?: () => { playersLayer: { children: TokenNode[] } };
  }
}

async function tokenLabels(page: Page) {
  return page.evaluate(() => {
    function labels(node: TokenNode): string[] {
      if (typeof node.text === "string") return [node.text];
      return node.children?.flatMap(labels) ?? [];
    }
    return window.__goalViewSlateTargets!().playersLayer.children.flatMap(labels);
  });
}

const arrow = {
  id: "arrow-1", kind: "straight-arrow", color: 0x00ff00, width: 2, opacity: 1, createdAt: 1,
  points: [{ x: 34, y: 20 }, { x: 44, y: 28 }],
};

async function openActions(page: Page) {
  const tokens = page.getByRole("button", { name: /^Player Tokens/ });
  if (!(await tokens.isVisible())) await button(page, "Open actions").click();
  return tokens;
}

async function expectTokens(page: Page, description: RegExp) {
  const tokens = await openActions(page);
  await tokens.getByText(description).waitFor();
}

async function selectTokens(page: Page, style: string, size: string) {
  const tokens = await openActions(page);
  if (await tokens.getAttribute("aria-expanded") !== "true") await tokens.click();
  await page.locator('[data-action="player-tokens-style"]').click();
  const styleChoice = page.getByRole("group", { name: "Player token style" }).getByRole("button", { name: style });
  await styleChoice.click();
  await page.locator('[data-action="player-tokens-size"]').click();
  const sizeChoice = page.getByRole("group", { name: "Player token size" }).getByRole("button", { name: size });
  await sizeChoice.click();
}

async function saveCurrent(page: Page) {
  await openActions(page);
  await button(page, "My Boards").click();
  await button(page, "Save Current").click();
  const records = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), savedBoardsKey);
  return records[0];
}

async function getDraft(page: Page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), activeDraftKey);
}

async function newTrainingPage() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("dialog", (dialog) => void dialog.accept());
  page.setDefaultTimeout(25_000);
  await page.addInitScript(() => {
    // Every test action happens before the regular autosave can rescue it.
    const realSetInterval = window.setInterval.bind(window);
    window.setInterval = (handler, timeout, ...args) =>
      realSetInterval(handler, timeout === 1200 ? 1_000_000 : timeout, ...args);
  });
  return page;
}

async function seedExistingBoard(page: Page) {
  await page.route(`${origin}/slate-fixture`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(`${origin}/slate-fixture`);
  await page.evaluate(({ key, player, arrow }) => {
    localStorage.setItem(key, JSON.stringify([{
      id: "legacy", name: "Legacy Practice", version: 1, createdAt: 1, updatedAt: 1,
      boardState: { players: [player], drawings: [arrow], playerPresentation: "practice" },
    }]));
  }, { key: savedBoardsKey, player, arrow });
  await page.goto(`${origin}${trainingRoute}?boardId=legacy`);
  await page.getByText("Loaded: Legacy Practice", { exact: true }).waitFor();
  await expectTokens(page, /Bib Token · Compact/);
  const old = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!)[0], savedBoardsKey);
  expect(old.boardState.playerPresentation).toBe("practice");
  expect(old.boardState.playerTokenStyle).toBeUndefined();
}

describe("Tactical Slate token persistence in Chromium", () => {
  it("reopens numbered and Bib choices, and an explicitly requested board wins over a stale draft", async () => {
    const page = await newTrainingPage();
    try {
      await seedExistingBoard(page);
      await selectTokens(page, "Vision V3", "Mini");
      const vision = await saveCurrent(page);
      expect(vision.boardState).toMatchObject({
        playerTokenStyle: "vision-v3", playerPresentation: "mini",
        players: [player], drawings: [arrow],
      });
      await page.goto(`${origin}${trainingRoute}?boardId=${vision.id}`);
      await page.getByText(`Loaded: ${vision.name}`, { exact: true }).waitFor();
      await expectTokens(page, /Vision V3 · Mini/);
      expect(await tokenLabels(page)).toContain("7");

      await selectTokens(page, "Bib Token", "Normal");
      const bib = await saveCurrent(page);
      expect(bib.boardState).toMatchObject({
        playerTokenStyle: "bib", playerPresentation: "normal", players: [player], drawings: [arrow],
      });
      await page.goto(`${origin}${trainingRoute}?boardId=${bib.id}`);
      await page.getByText(`Loaded: ${bib.name}`, { exact: true }).waitFor();
      await expectTokens(page, /Bib Token · Normal/);
      expect(await tokenLabels(page)).not.toContain("7");

      await selectTokens(page, "Vision V3", "Mini");
      const draft = await getDraft(page);
      expect(draft.boardState.playerTokenStyle).toBe("vision-v3");
      await page.goto(`${origin}${trainingRoute}?boardId=missing`);
      await page.getByRole("dialog", { name: "Recovered board draft" }).waitFor();
      expect((await getDraft(page)).boardState.playerTokenStyle).toBe("vision-v3");
      await page.goto(`${origin}${trainingRoute}?boardId=${bib.id}`);
      const discardMessage = page.getByText("Load this board and discard the recovered draft?", { exact: true });
      await discardMessage.waitFor();
      await button(page, "Cancel").click();
      await discardMessage.waitFor({ state: "hidden" });
      await page.getByRole("dialog", { name: "Recovered board draft" }).waitFor();
      expect(await getDraft(page)).toEqual(draft);
      await page.goto(`${origin}${trainingRoute}?boardId=${bib.id}`);
      await button(page, "Discard & Continue").click();
      await page.getByText(`Loaded: ${bib.name}`, { exact: true }).waitFor();
      await expectTokens(page, /Bib Token · Normal/);
      expect(await tokenLabels(page)).not.toContain("7");
      expect(await getDraft(page)).toBeNull();
      expect(await page.getByRole("dialog", { name: "Recovered board draft" }).count()).toBe(0);
    } finally {
      await page.close();
    }
  }, 150_000);

  it("persists immediately and after backgrounding, and survives two immediate recoveries", async () => {
    const page = await newTrainingPage();
    try {
      await seedExistingBoard(page);
      await selectTokens(page, "Vision V3", "Mini");
      const draft = await getDraft(page);
      expect(draft.boardState).toMatchObject({
        playerTokenStyle: "vision-v3", playerPresentation: "mini", players: [player], drawings: [arrow],
      });

      // Drag the actual numbered player after the last selection write.
      // The dev Goal View hook exposes the same Pixi token and world transform.
      const point = await page.evaluate(() => {
        const position = window.__goalViewSlateTargets!().playersLayer.children[0].getGlobalPosition();
        const canvas = document.querySelector("canvas")!.getBoundingClientRect();
        return { x: canvas.left + position.x, y: canvas.top + position.y };
      });
      await page.keyboard.press("Escape");
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.move(point.x + 65, point.y + 25, { steps: 5 });
      await page.mouse.up();
      expect(await getDraft(page)).toEqual(draft);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const backgrounded = await getDraft(page);
      expect(backgrounded.boardState.players[0].x).not.toBe(player.x);
      expect(backgrounded.boardState).toMatchObject({
        playerTokenStyle: "vision-v3", playerPresentation: "mini", players: [{ number: 7 }], drawings: [arrow],
      });
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
      expect(await getDraft(page)).toEqual(backgrounded);

      for (let reopen = 0; reopen < 2; reopen += 1) {
        await page.reload();
        await page.getByRole("dialog", { name: "Recovered board draft" }).getByRole("button", { name: "Resume" }).click();
        await expectTokens(page, /Vision V3 · Mini/);
        expect(await tokenLabels(page)).toContain("7");
        expect(await getDraft(page)).toEqual(backgrounded);
      }
      const saved = await saveCurrent(page);
      expect(saved.boardState).toMatchObject({
        playerTokenStyle: "vision-v3", playerPresentation: "mini",
        players: backgrounded.boardState.players, drawings: [arrow],
      });
      expect(await getDraft(page)).toBeNull();
    } finally {
      await page.close();
    }
  }, 150_000);
});
