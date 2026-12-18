// @vitest-environment jsdom
// V1.2 Stage B: title typography and optional underline.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { BRAND, TITLE_LOOKS, drawTitleCard, titleLayout, titleLook, type Ctx2D } from "./montage-compose";
import { TITLE_STYLES, emptyProject, type MontageProject } from "./montage-plan";
import type { Capabilities, RenderRequest } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(cleanup);

const GRAD = { addColorStop: () => undefined };
function recorder() {
  const log: { op: string; arg?: unknown; font?: unknown; fill?: unknown }[] = [];
  const grad = GRAD;
  const target: Record<string, unknown> = {
    fillStyle: "#000", font: "", letterSpacing: "0px",
    measureText: (t: string) => ({ width: t.length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillText(t: string) { log.push({ op: "fillText", arg: t, font: target.font, fill: target.fillStyle }); },
    strokeText(t: string) { log.push({ op: "strokeText", arg: t }); },
    fillRect(...a: number[]) { log.push({ op: "fillRect", arg: a, fill: target.fillStyle }); },
  };
  const ctx = new Proxy(target, { get: (t, k) => (k in t ? t[k as string] : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } }) as unknown as Ctx2D;
  return { ctx, log };
}
const green = (log: ReturnType<typeof recorder>["log"]) => log.filter((e) => e.op === "fillRect" && e.fill === BRAND.green);

describe("title looks", () => {
  it("offers Classic plus Normal, Bold, Italic, Elegant, Cinematic and Sports Bold", () => {
    expect(TITLE_STYLES.map((t) => t.label)).toEqual(["Classic", "Normal", "Bold", "Italic", "Elegant", "Cinematic", "Sports Bold"]);
  });
  it("Classic is the original look: Barlow Condensed 800 italic, upper case; an absent style means Classic", () => {
    expect(titleLook(undefined)).toBe(TITLE_LOOKS.classic);
    expect(TITLE_LOOKS.classic.font(100)).toMatch(/^italic 800 100px "PV Cover Display"/);
    expect(TITLE_LOOKS.classic.upper).toBe(true);
  });
  it("uses only bundled Barlow or the device serif: no external fonts", () => {
    for (const look of Object.values(TITLE_LOOKS)) expect(look.font(50) + look.subFont(50)).not.toMatch(/https?:|url\(/);
  });

  it("legacy titles (no style/underline fields) still draw the green line; underline off removes it; layout recentres", () => {
    const legacy = recorder();
    drawTitleCard(legacy.ctx, "Kickouts", "Round 3", 1080, 1920, "brand");
    expect(green(legacy.log)).toHaveLength(1);
    const off = recorder();
    drawTitleCard(off.ctx, "Kickouts", "Round 3", 1080, 1920, "brand", null, "classic", false);
    expect(green(off.log)).toHaveLength(0);
    const m = (t: string, s: number) => t.length * s * 0.5;
    const withLine = titleLayout(m, m, "Kickouts", "", 1080, 1920, TITLE_LOOKS.classic, true);
    const noLine = titleLayout(m, m, "Kickouts", "", 1080, 1920, TITLE_LOOKS.classic, false);
    expect(noLine.titleY).toBeGreaterThan(withLine.titleY); // single block is centred without the line
    expect(titleLayout(m, m, "Kickouts", "x", 1080, 1920).accent).toEqual(titleLayout(m, m, "Kickouts", "x", 1080, 1920, TITLE_LOOKS.classic, true).accent);
  });

  it("each style draws with its own font; Normal keeps case; Cinematic is spaced; Sports Bold outlines", () => {
    const fonts: Record<string, unknown> = {};
    for (const { value } of TITLE_STYLES) {
      const r = recorder();
      drawTitleCard(r.ctx, "Kickout plan", "", 1080, 1920, "brand", "#ffffff", value, false);
      const text = r.log.find((e) => e.op === "fillText")!;
      fonts[value] = String(text.font).replace(/\d+(\.\d+)?px/, "Npx");
      if (value === "normal" || value === "italic" || value === "elegant") expect(r.log.some((e) => e.arg === "Kickout plan")).toBe(true);
      else expect(r.log.some((e) => e.arg === "KICKOUT PLAN")).toBe(true);
      expect(r.log.some((e) => e.op === "strokeText")).toBe(value === "sportsBold");
    }
    expect(new Set(Object.values(fonts)).size).toBe(7 - 1); // bold and classic differ; sportsBold shares Classic's font but outlines/size differ
    expect(String(fonts.elegant)).toMatch(/serif/);
  });

  it("custom colour applies in every style, including with the underline off", () => {
    for (const { value } of TITLE_STYLES) {
      const r = recorder();
      drawTitleCard(r.ctx, "Kickouts", "Round 3", 1080, 1920, "brand", "#facc15", value, false);
      expect(r.log.filter((e) => e.op === "fillText").every((e) => e.fill === "#facc15")).toBe(true);
    }
  });

  it("is deterministic: the same inputs give the same drawing (preview = MP4 path)", () => {
    const a = recorder(), b = recorder();
    drawTitleCard(a.ctx, "Kickouts", "Round 3", 1080, 1920, "brand", "#60a5fa", "cinematic", true);
    drawTitleCard(b.ctx, "Kickouts", "Round 3", 1080, 1920, "brand", "#60a5fa", "cinematic", true);
    expect(a.log).toEqual(b.log);
  });
});

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
describe("title controls", () => {
  it("new projects start with underline off; opening and closing are independent; both reach preview and renderer", async () => {
    expect(emptyProject().opening).toMatchObject({ style: "classic", underline: false });
    expect(emptyProject().closing).toMatchObject({ style: "classic", underline: false });
    const previews: MontageProject[] = [];
    let req: RenderRequest | null = null;
    const engine = {
      probe: async () => caps, probeVideo: async () => ({ kind: "video", width: 1, height: 1, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 8, hasAudio: false, audioCodec: null, thumbnail: null }),
      probeImage: async (file: File) => ({ kind: "image", width: 1, height: 1, thumbnail: null, file }), probeMusic: async () => { throw new Error("x"); },
      previewFrame: async (p: MontageProject) => { previews.push(p); return null; }, render: async (r: RenderRequest) => { req = r; throw new Error("stop"); },
      playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }), cleanup: async () => 0, takeInterruptedRun: () => null,
    } as unknown as MakerEngine;
    render(<MontageMakerScreen engine={engine} />);
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /^Titles/ }));
    fireEvent.click(screen.getByLabelText("Opening title"));
    fireEvent.click(screen.getByLabelText("Closing title"));
    fireEvent.change(screen.getByLabelText("Opening title text"), { target: { value: "Hello" } });
    const underlines = screen.getAllByLabelText(/Decorative underline/) as HTMLInputElement[];
    expect(underlines).toHaveLength(2);
    expect(underlines.every((u) => !u.checked)).toBe(true);
    fireEvent.click(within_(screen.getByRole("group", { name: "Opening title style" }), "Cinematic"));
    fireEvent.click(underlines[0]);
    fireEvent.click(within_(screen.getByRole("group", { name: "Closing title style" }), "Sports Bold"));
    expect(within_(screen.getByRole("group", { name: "Opening title style" }), "Cinematic").getAttribute("aria-pressed")).toBe("true");
    expect(within_(screen.getByRole("group", { name: "Closing title style" }), "Cinematic").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getAllByRole("button", { name: "Preview frame" })[0]);
    await waitFor(() => expect(previews.length).toBe(1));
    expect(previews[0].opening).toMatchObject({ style: "cinematic", underline: true });
    expect(previews[0].closing).toMatchObject({ style: "sportsBold", underline: false });
    fireEvent.change(screen.getByLabelText("Closing title text"), { target: { value: "Bye" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(req).not.toBeNull());
    const sent = (req as unknown as RenderRequest).project;
    expect(sent.opening).toMatchObject({ style: "cinematic", underline: true });
    expect(sent.closing).toMatchObject({ style: "sportsBold", underline: false });
  });
});
function within_(group: HTMLElement, name: string): HTMLElement {
  return Array.from(group.querySelectorAll("button")).find((b) => b.textContent === name)!;
}
