// @vitest-environment jsdom
// V1.2: the provisional two-minute / 40-item limits; storage pre-flight (V1.1). The ?trial= options are retired.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { MAX_ITEMS, MAX_MONTAGE_SECONDS, checkProject, currentLimits, emptyProject, estimateOutputBytes, storageShortfall, type MediaItem } from "./montage-plan";
import type { Capabilities, ProbedVideo } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/internal/montage-maker"); });

describe("limits", () => {
  it("are two minutes and 40 items; the three- and five-minute trials are gone", () => {
    expect(MAX_MONTAGE_SECONDS).toBe(120);
    expect(MAX_ITEMS).toBe(40);
    expect(currentLimits()).toEqual({ seconds: 120, items: 40 });
    window.history.replaceState(null, "", "/internal/montage-maker?trial=5");
    expect(currentLimits()).toEqual({ seconds: 120, items: 40 });
  });
  it("checkProject enforces them", () => {
    const img = (i: number, seconds: number): MediaItem => ({ id: `i${i}`, kind: "image", file: new File(["x"], `p${i}.jpg`), caption: "", width: 10, height: 10, seconds } as unknown as MediaItem);
    const tooMany = { ...emptyProject(), items: Array.from({ length: 41 }, (_, i) => img(i, 1)) };
    expect(checkProject(tooMany).some((x) => x.field === "items" && /Up to 40/.test(x.message))).toBe(true);
    expect(checkProject({ ...emptyProject(), items: Array.from({ length: 40 }, (_, i) => img(i, 1)) }).some((x) => x.field === "items")).toBe(false);
    const tooLong = { ...emptyProject(), items: Array.from({ length: 31 }, (_, i) => img(i, 4)) }; // 124 s
    expect(checkProject(tooLong).some((x) => x.field === "duration" && /limit is 2:00/.test(x.message))).toBe(true);
    expect(checkProject({ ...emptyProject(), items: Array.from({ length: 30 }, (_, i) => img(i, 4)) }).some((x) => x.field === "duration")).toBe(false); // 120 s exactly
  });
});

describe("storage pre-flight", () => {
  it("estimates the MP4 from the bitrates", () => {
    expect(estimateOutputBytes(120)).toBeGreaterThan(90e6);
    expect(estimateOutputBytes(120)).toBeLessThan(110e6);
  });
  it("blocks only when the browser reports clearly too little room", () => {
    expect(storageShortfall({ quota: 10e9, usage: 1e9 }, 120)).toBeNull();
    expect(storageShortfall({ quota: 400e6, usage: 300e6 }, 120)).toMatch(/Not enough free storage/);
    expect(storageShortfall(undefined, 120)).toBeNull();
    expect(storageShortfall({}, 120)).toBeNull();
  });
});

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
const video: ProbedVideo = { kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 100, hasAudio: true, audioCodec: "aac", thumbnail: null };
const engine = (render = vi.fn()) => ({
  probe: async () => caps, probeVideo: async () => video, probeImage: async (file: File) => ({ kind: "image", width: 1, height: 1, thumbnail: null, file }),
  probeMusic: async () => { throw new Error("x"); }, previewFrame: async () => null, render,
  playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }), cleanup: async () => 0, takeInterruptedRun: () => null,
}) as unknown as MakerEngine;

describe("Maker screen", () => {
  it("shows the two-minute total and keeps a video that goes past it, showing the excess and disabling Create", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    expect(screen.getByTestId("total").textContent).toContain("/ 2:00.0");
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [new File(["d"], "a.mp4", { type: "video/mp4" }), new File(["d"], "b.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(2));
    expect(screen.getByTestId("duration-status").textContent).toMatch(/over — export off/);
    expect(screen.queryByText(/trimmed to the first/)).toBeNull();
    expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(true);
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
