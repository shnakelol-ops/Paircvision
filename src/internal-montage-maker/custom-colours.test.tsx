// @vitest-environment jsdom
// V1.1: custom title and caption colours. Preview and MP4 share drawStill/drawCaption; these tests pin the colour path.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { BRAND, captionRuns, drawCaption, drawTitleCard, type Ctx2D } from "./montage-compose";
import { DEFAULT_CAPTION_STYLE, normalizeHex, type MontageProject } from "./montage-plan";
import type { Capabilities, ProbedVideo, RenderRequest } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(cleanup);

/** A canvas stand-in that records the fillStyle in force at every fillText. */
function recorder() {
  const drawn: { text: string; fill: unknown }[] = [];
  const grad = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {
    fillStyle: "#000", measureText: (t: string) => ({ width: t.length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillText(t: string) { drawn.push({ text: t, fill: target.fillStyle }); },
  };
  const ctx = new Proxy(target, { get: (t, k) => (k in t ? t[k as string] : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } }) as unknown as Ctx2D;
  return { ctx, drawn };
}

describe("normalizeHex", () => {
  it("accepts #rgb and #rrggbb, rejects everything else", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" #FACC15 ")).toBe("#facc15");
    for (const bad of ["red", "#12", "#12345", "javascript:1", "", null, undefined, 5]) expect(normalizeHex(bad)).toBeNull();
  });
});

describe("custom colours in the drawing code (used by both preview and MP4)", () => {
  it("title card: custom colour on title and second line; default colours when unset or invalid", () => {
    const a = recorder();
    drawTitleCard(a.ctx, "Kickouts", "Round 3", 1080, 1920, "brand", "#facc15");
    expect(a.drawn.map((d) => d.fill)).toEqual(["#facc15", "#facc15"]);
    for (const c of [undefined, null, "not-a-colour"]) {
      const b = recorder();
      drawTitleCard(b.ctx, "Kickouts", "Round 3", 1080, 1920, "brand", c);
      expect(b.drawn.map((d) => d.fill)).toEqual([BRAND.text, BRAND.muted]);
    }
  });

  it("captions: custom colour applies to every run; existing colours are unchanged", () => {
    expect(captionRuns("Press high", 0, 1, "custom", "#ef4444")).toEqual([{ text: "Press high", color: "#ef4444" }]);
    expect(captionRuns("Press high", 0, 1, "custom", "bad")).toEqual([{ text: "Press high", color: BRAND.text }]);
    expect(captionRuns("Press high", 0, 1, "whiteGreen")).toEqual([{ text: "Press ", color: BRAND.text }, { text: "high", color: BRAND.wordVision }]);
    const r = recorder();
    drawCaption(r.ctx, "Press high", 1080, 1920, { ...DEFAULT_CAPTION_STYLE, colour: "custom", customColour: "#60a5fa" });
    expect(r.drawn.length).toBeGreaterThan(0);
    expect(r.drawn.every((d) => d.fill === "#60a5fa")).toBe(true);
    const d = recorder();
    drawCaption(d.ctx, "Press high", 1080, 1920);
    expect(d.drawn.every((x) => x.fill === BRAND.text)).toBe(true);
  });

  it("the default caption style is still white", () => {
    expect(DEFAULT_CAPTION_STYLE).toEqual({ preset: "standard", size: "medium", position: "bottom", colour: "white" });
  });
});

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
const video: ProbedVideo = { kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 12, hasAudio: true, audioCodec: "aac", thumbnail: null };

describe("colour pickers in the Maker", () => {
  it("sends the chosen title and caption colours to both the preview and the renderer", async () => {
    let req: RenderRequest | null = null;
    const previews: MontageProject[] = [];
    const engine = {
      probe: async () => caps, probeVideo: async () => video,
      probeImage: async (file: File) => ({ kind: "image", width: 10, height: 10, thumbnail: null, file }),
      probeMusic: async () => { throw new Error("x"); },
      previewFrame: async (p: MontageProject) => { previews.push(p); return null; },
      render: async (r: RenderRequest) => { req = r; throw new Error("stop"); },
      playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }),
      cleanup: async () => 0, takeInterruptedRun: () => null,
    } as unknown as MakerEngine;
    render(<MontageMakerScreen engine={engine} />);
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: /^Titles/ }));
    fireEvent.click(screen.getByLabelText("Opening title"));
    fireEvent.change(screen.getByLabelText("Opening title text"), { target: { value: "Kickouts" } });
    expect(screen.getByRole("button", { name: "Opening title colour Yellow" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Opening title colour Yellow" }));
    expect(screen.getByRole("button", { name: "Opening title colour Yellow" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Opening title colour custom"), { target: { value: "#123456" } });
    expect(screen.getByRole("button", { name: "Opening title colour Yellow" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getAllByRole("button", { name: "Preview frame" })[0]);
    await waitFor(() => expect(previews.length).toBe(1));
    expect(previews[0].opening.colour).toBe("#123456");

    fireEvent.click(screen.getByRole("button", { name: /^Captions/ }));
    expect(screen.queryByLabelText("Caption colour custom")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("Caption colour custom"), { target: { value: "#ef4444" } });

    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(req).not.toBeNull());
    const sent = (req as unknown as RenderRequest).project;
    expect(sent.opening.colour).toBe("#123456");
    expect(sent.captionStyle).toMatchObject({ colour: "custom", customColour: "#ef4444" });
    expect(sent.closing.colour).toBeUndefined();
  });

  it("keeps the three existing caption colour choices", () => {
    render(<MontageMakerScreen engine={{ probe: async () => caps, takeInterruptedRun: () => null, cleanup: async () => 0 } as unknown as MakerEngine} />);
    fireEvent.click(screen.getByRole("button", { name: /^Captions/ }));
    for (const n of ["White", "Green", "White & Green", "Custom"]) expect(screen.getAllByRole("button", { name: n }).length).toBeGreaterThan(0);
  });
});
