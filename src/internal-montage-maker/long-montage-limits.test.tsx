// @vitest-environment jsdom
// V1.1 item 7: production limits are unchanged; longer limits exist only behind an explicit ?trial= address.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { MAX_ITEMS, MAX_MONTAGE_SECONDS, checkProject, currentLimits, emptyProject, estimateOutputBytes, storageShortfall, type MediaItem } from "./montage-plan";
import type { Capabilities, ProbedVideo } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/internal/montage-maker"); });

describe("limits", () => {
  it("production limits stay 60 s and 20 items", () => {
    expect(MAX_MONTAGE_SECONDS).toBe(60);
    expect(MAX_ITEMS).toBe(20);
    expect(currentLimits("")).toEqual({ seconds: 60, items: 20, trialMinutes: null });
    for (const q of ["?trial=", "?trial=10", "?trial=abc", "?trial=5x", "?x=1"]) expect(currentLimits(q).trialMinutes).toBeNull();
  });
  it("?trial=2|3|5 opts in to 2/3/5 minutes and tops out at 5 min and 100 items", () => {
    expect(currentLimits("?trial=2")).toEqual({ seconds: 120, items: 40, trialMinutes: 2 });
    expect(currentLimits("?trial=3")).toEqual({ seconds: 180, items: 60, trialMinutes: 3 });
    expect(currentLimits("?trial=5")).toEqual({ seconds: 300, items: 100, trialMinutes: 5 });
  });
  it("checkProject enforces whichever limits are in force", () => {
    const img = (i: number): MediaItem => ({ id: `i${i}`, kind: "image", file: new File(["x"], `p${i}.jpg`), caption: "", width: 10, height: 10, seconds: 4 } as unknown as MediaItem);
    const p = { ...emptyProject(), items: Array.from({ length: 21 }, (_, i) => img(i)) };
    expect(checkProject(p).some((x) => x.field === "items" && /Up to 20/.test(x.message))).toBe(true);
    expect(checkProject(p, currentLimits("?trial=2")).some((x) => x.field === "items")).toBe(false);
    expect(checkProject(p).some((x) => x.field === "duration")).toBe(true); // 84 s > 60 s
    expect(checkProject(p, currentLimits("?trial=2")).some((x) => x.field === "duration")).toBe(false);
  });
});

describe("storage pre-flight", () => {
  it("estimates the MP4 from the bitrates", () => {
    expect(estimateOutputBytes(300)).toBeGreaterThan(230e6);
    expect(estimateOutputBytes(300)).toBeLessThan(270e6);
  });
  it("blocks only when the browser reports clearly too little room", () => {
    expect(storageShortfall({ quota: 10e9, usage: 1e9 }, 300)).toBeNull();
    expect(storageShortfall({ quota: 400e6, usage: 300e6 }, 300)).toMatch(/Not enough free storage/);
    expect(storageShortfall(undefined, 300)).toBeNull();
    expect(storageShortfall({}, 300)).toBeNull();
  });
});

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
const video: ProbedVideo = { kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 40, hasAudio: true, audioCodec: "aac", thumbnail: null };
const engine = (render = vi.fn()) => ({
  probe: async () => caps, probeVideo: async () => video, probeImage: async (file: File) => ({ kind: "image", width: 1, height: 1, thumbnail: null, file }),
  probeMusic: async () => { throw new Error("x"); }, previewFrame: async () => null, render,
  playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }), cleanup: async () => 0, takeInterruptedRun: () => null,
}) as unknown as MakerEngine;

describe("Maker screen", () => {
  it("normal address: 60 s limit, no trial banner; a 40 s video then a second one is trimmed to the room left", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    expect(screen.queryByTestId("trial-banner")).toBeNull();
    expect(screen.getByTestId("total").textContent).toContain("/ 1:00.0");
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.mp4", { type: "video/mp4" }), new File(["d"], "b.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(2));
    expect(screen.getByText(/b\.mp4: trimmed to the first/)).toBeTruthy();
  });
  it("?trial=3 shows a banner and the longer limit", async () => {
    window.history.replaceState(null, "", "/internal/montage-maker?trial=3");
    render(<MontageMakerScreen engine={engine()} />);
    expect(screen.getByTestId("trial-banner").textContent).toMatch(/3 min and 60 items/);
    expect(screen.getByTestId("total").textContent).toContain("/ 3:00.0");
  });
  it("refuses to start when the browser reports too little storage", async () => {
    const render_ = vi.fn();
    Object.defineProperty(navigator, "storage", { configurable: true, value: { estimate: async () => ({ quota: 100e6, usage: 99e6 }) } });
    render(<MontageMakerScreen engine={engine(render_)} />);
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Not enough free storage/));
    expect(render_).not.toHaveBeenCalled();
    Object.defineProperty(navigator, "storage", { configurable: true, value: undefined });
  });
});
