// @vitest-environment jsdom
// V1.2 Stage C: solid, gradient, seasonal and photo backgrounds.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { IMAGE_BACKGROUND_DIM, coverRect, isLightBackground, paintBackground } from "./montage-background";
import { BRAND, drawBackground, drawTitleCard, type Ctx2D } from "./montage-compose";
import { GRADIENT_BACKGROUNDS, IMAGE_MAX_BYTES, SCENE_BACKGROUNDS, SOLID_BACKGROUNDS, checkProject, emptyProject, normalizeBackground, type Background, type MontageProject } from "./montage-plan";
import { MediaProbeError, renderBackgroundLayer, type Capabilities, type RenderRequest } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const GRAD = { addColorStop: vi.fn() };
function recorder() {
  const log: { op: string; args: unknown[]; fill?: unknown }[] = [];
  const target: Record<string, unknown> = { fillStyle: "#000", measureText: (t: string) => ({ width: t.length * 10 }) };
  const ctx = new Proxy(target, {
    get: (t, k) => {
      if (k in t) return t[k as string];
      if (k === "createLinearGradient" || k === "createRadialGradient") return (...a: unknown[]) => { log.push({ op: String(k), args: a }); return GRAD; };
      return (...a: unknown[]) => { log.push({ op: String(k), args: a, fill: t.fillStyle }); };
    },
    set: (t, k, v) => { t[k as string] = v; return true; },
  }) as unknown as Ctx2D;
  return { ctx, log };
}

describe("background model", () => {
  it("lists navy, black, white, red, green, blue, four gradients and three seasonal scenes", () => {
    expect(SOLID_BACKGROUNDS.map((s) => s.label)).toEqual(["PáircVision navy", "Black", "White", "Red", "Green", "Blue"]);
    expect(GRADIENT_BACKGROUNDS.map((g) => g.label)).toEqual(["Dark cinematic", "Warm", "Cool", "Festive"]);
    expect(SCENE_BACKGROUNDS.map((s) => s.label)).toEqual(["Christmas", "Halloween", "Celebration"]);
  });
  it("new projects keep the existing navy default; unknown values fall back to navy", () => {
    expect(emptyProject().background).toBe("brand");
    for (const bad of [undefined, 3, "purple", "custom:red", "gradient:nope", "scene:easter"]) expect(normalizeBackground(bad)).toBe("brand");
    expect(normalizeBackground("custom:#ABC")).toBe("custom:#aabbcc");
    expect(normalizeBackground("black")).toBe("black");
    expect(normalizeBackground("scene:christmas")).toBe("scene:christmas");
  });
  it("an image background needs a photo, and the photo is size-checked", () => {
    const p: MontageProject = { ...emptyProject(), background: "image" };
    expect(checkProject(p).some((x) => x.field === "background" && /Choose a background photo/.test(x.message))).toBe(true);
    const big = new File(["x"], "bg.jpg"); Object.defineProperty(big, "size", { value: IMAGE_MAX_BYTES + 1 });
    expect(checkProject({ ...p, backgroundImage: { file: big, width: 10, height: 10 } }).some((x) => /limit is/.test(x.message))).toBe(true);
    expect(checkProject({ ...p, backgroundImage: { file: new File(["x"], "bg.jpg"), width: 10, height: 10 } }).some((x) => x.field === "background")).toBe(false);
  });
});

describe("painting", () => {
  it("existing backgrounds are drawn exactly as before: navy gradient + green glow; black is #000", () => {
    const n = recorder(); paintBackground(n.ctx, 1080, 1920, "brand");
    expect(n.log.map((e) => e.op)).toEqual(["createLinearGradient", "fillRect", "createRadialGradient", "fillRect"]);
    expect(GRAD.addColorStop).toHaveBeenCalledWith(0, "#0b1428");
    expect(GRAD.addColorStop).toHaveBeenCalledWith(1, "#050a16");
    const b = recorder(); paintBackground(b.ctx, 1080, 1920, "black");
    expect(b.log).toEqual([{ op: "fillRect", args: [0, 0, 1080, 1920], fill: "#000000" }]);
  });
  it("solid colours, custom colour and gradients", () => {
    for (const s of SOLID_BACKGROUNDS.filter((x) => x.hex)) {
      const r = recorder(); paintBackground(r.ctx, 100, 100, s.id);
      expect(r.log[0]).toMatchObject({ op: "fillRect", fill: s.hex });
    }
    const c = recorder(); paintBackground(c.ctx, 100, 100, "custom:#336699");
    expect(c.log[0]).toMatchObject({ op: "fillRect", fill: "#336699" });
    GRAD.addColorStop.mockClear();
    const g = recorder(); paintBackground(g.ctx, 100, 100, "gradient:festive");
    expect(GRAD.addColorStop.mock.calls.map((a) => a[1])).toEqual(["#0b3d1e", "#145a2c", "#8b1a1a"]);
    expect(g.log.at(-1)?.op).toBe("fillRect");
  });
  it.each([[1080, 1920], [1080, 1080], [1920, 1080]])("seasonal scenes draw deterministically at %i×%i with finite coordinates", (W, H) => {
    for (const sc of SCENE_BACKGROUNDS) {
      const bg = `scene:${sc.id}` as Background;
      const a = recorder(), b = recorder();
      paintBackground(a.ctx, W, H, bg); paintBackground(b.ctx, W, H, bg);
      expect(a.log.length).toBeGreaterThan(20);
      expect(a.log).toEqual(b.log);
      for (const e of a.log) for (const v of e.args) if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
    }
  });
  it("a photo is drawn cover-fit with one drawImage and a light dim; no photo falls back to navy", () => {
    expect(coverRect(2000, 1000, 1080, 1920)).toEqual({ sx: 718.75, sy: 0, sw: 562.5, sh: 1000 });
    const r = coverRect(1000, 1000, 1080, 1920);
    expect(r.sw / r.sh).toBeCloseTo(1080 / 1920);
    const img = { width: 3000, height: 2000 } as unknown as CanvasImageSource & { width: number; height: number };
    const p = recorder(); paintBackground(p.ctx, 1080, 1920, "image", img);
    expect(p.log.filter((e) => e.op === "drawImage")).toHaveLength(1);
    expect(p.log.at(-1)).toMatchObject({ op: "fillRect", fill: `rgba(0,0,0,${IMAGE_BACKGROUND_DIM})` });
    const none = recorder(); paintBackground(none.ctx, 1080, 1920, "image", null);
    expect(none.log.some((e) => e.op === "drawImage")).toBe(false);
    expect(none.log[0].op).toBe("createLinearGradient");
  });
  it("drawBackground (shared by preview and MP4) is the same code path", () => {
    const a = recorder(), b = recorder();
    drawBackground(a.ctx, 400, 300, "scene:halloween"); paintBackground(b.ctx, 400, 300, "scene:halloween");
    expect(a.log).toEqual(b.log);
  });
  it("title text defaults to dark on a white background only; a custom colour always wins", () => {
    expect(isLightBackground("white")).toBe(true);
    expect(isLightBackground("brand")).toBe(false);
    const fills = (bg: Background, colour?: string) => { const r = recorder(); drawTitleCard(r.ctx, "Hi", "", 1080, 1920, bg, colour); return r.log.filter((e) => e.op === "fillText").map((e) => e.fill); };
    expect(fills("white")).toEqual([BRAND.navy]);
    expect(fills("brand")).toEqual([BRAND.text]);
    expect(fills("white", "#ef4444")).toEqual(["#ef4444"]);
  });
});

describe("render-time background layer", () => {
  it("decodes a background photo exactly once and releases it; other backgrounds decode nothing", async () => {
    const close = vi.fn();
    const decode = vi.fn(async () => ({ width: 4000, height: 3000, close }));
    vi.stubGlobal("createImageBitmap", decode);
    const ctx = { ...recorder().ctx } as unknown as CanvasRenderingContext2D;
    const fake = { getContext: () => recorder().ctx, width: 0, height: 0 };
    vi.stubGlobal("OffscreenCanvas", function (this: unknown) { return fake; } as unknown as typeof OffscreenCanvas);
    void ctx;
    const withPhoto: MontageProject = { ...emptyProject(), background: "image", backgroundImage: { file: new File(["x"], "bg.jpg"), width: 4000, height: 3000 } };
    await renderBackgroundLayer(withPhoto, 1080, 1920);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    decode.mockClear();
    await renderBackgroundLayer({ ...emptyProject(), background: "scene:christmas" }, 1080, 1920);
    expect(decode).not.toHaveBeenCalled();
  });
  it("reports a background photo that can no longer be read", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("gone"); }));
    vi.stubGlobal("OffscreenCanvas", function () { return { getContext: () => recorder().ctx }; } as unknown as typeof OffscreenCanvas);
    await expect(renderBackgroundLayer({ ...emptyProject(), background: "image", backgroundImage: { file: new File(["x"], "bg.jpg"), width: 1, height: 1 } }, 100, 100)).rejects.toThrow(/background photo could not be read/);
  });
});

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
function engine(over: Record<string, unknown> = {}) {
  const reqs: RenderRequest[] = [];
  const previews: MontageProject[] = [];
  const e = {
    probe: async () => caps, probeVideo: async () => { throw new Error("x"); },
    probeImage: async (file: File) => ({ kind: "image", width: 4000, height: 3000, thumbnail: null, file }), probeMusic: async () => { throw new Error("x"); },
    previewFrame: async (p: MontageProject) => { previews.push(p); return null; }, render: async (r: RenderRequest) => { reqs.push(r); throw new Error("stop"); },
    playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }), cleanup: async () => 0, takeInterruptedRun: () => null, ...over,
  } as unknown as MakerEngine;
  return { e, reqs, previews };
}
const open = () => fireEvent.click(screen.getByRole("button", { name: /^Format and Background/ }));
const bgBtn = (n: string) => screen.getByRole("button", { name: `Background ${n}` });

describe("Background selector", () => {
  it("replaces the old checkbox with swatches; navy is selected by default and the choice is summarised", () => {
    render(<MontageMakerScreen engine={engine().e} />);
    open();
    expect(screen.queryByLabelText(/PáircVision navy background \(off = black\)/)).toBeNull();
    expect(bgBtn("PáircVision navy").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^Format and Background/ }).textContent).toContain("PáircVision navy background");
    fireEvent.click(bgBtn("Christmas"));
    expect(bgBtn("Christmas").getAttribute("aria-pressed")).toBe("true");
    expect(bgBtn("PáircVision navy").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: /^Format and Background/ }).textContent).toContain("Christmas background");
  });

  it("sends the chosen background to the frame preview and the renderer", async () => {
    const { e, reqs, previews } = engine();
    render(<MontageMakerScreen engine={e} />);
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(1));
    open();
    fireEvent.click(bgBtn("Dark cinematic"));
    fireEvent.click(screen.getAllByRole("button", { name: /^Edit/ })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Preview frame" })[0]);
    await waitFor(() => expect(previews.length).toBe(1));
    expect(previews[0].background).toBe("gradient:cinematic");
    fireEvent.change(screen.getByLabelText("Background custom colour"), { target: { value: "#445566" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(reqs.length).toBe(1));
    expect(reqs[0].project.background).toBe("custom:#445566");
  });

  it("choosing a gallery photo goes through the engine's size-checked snapshot, then selects it; foreground items are untouched", async () => {
    const probeImage = vi.fn(async (file: File) => ({ kind: "image", width: 4000, height: 3000, thumbnail: null, file: new File(["snap"], file.name) }));
    const { e, reqs } = engine({ probeImage });
    render(<MontageMakerScreen engine={e} />);
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(1));
    probeImage.mockClear();
    open();
    fireEvent.change(screen.getByLabelText("Background photo"), { target: { files: [new File(["pic"], "Pitch.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(screen.getByRole("group", { name: "Background" }).textContent).toContain("Pitch.jpg"));
    expect(probeImage).toHaveBeenCalledTimes(1);
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(reqs.length).toBe(1));
    expect(reqs[0].project.background).toBe("image");
    expect(reqs[0].project.backgroundImage?.file.name).toBe("Pitch.jpg");
    expect(reqs[0].project.items).toHaveLength(1);
    expect(reqs[0].project.items[0]).toMatchObject({ kind: "image" });
  });

  it("shows the engine's refusal (for example too large) and keeps the previous background", async () => {
    const { e } = engine({ probeImage: vi.fn(async (f: File) => { if (f.name === "huge.jpg") throw new MediaProbeError("huge.jpg is 30 MB; the limit for images is 25 MB."); return { kind: "image", width: 1, height: 1, thumbnail: null, file: f }; }) });
    render(<MontageMakerScreen engine={e} />);
    open();
    fireEvent.click(bgBtn("Blue"));
    fireEvent.change(screen.getByLabelText("Background photo"), { target: { files: [new File(["x"], "huge.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/limit for images/));
    expect(bgBtn("Blue").getAttribute("aria-pressed")).toBe("true");
  });

  it("blocks Create while Photo is selected without a photo is impossible: picking a photo is the only way to select it", () => {
    render(<MontageMakerScreen engine={engine().e} />);
    open();
    expect(screen.queryByRole("button", { name: "Background Photo" })).toBeNull();
  });
});
