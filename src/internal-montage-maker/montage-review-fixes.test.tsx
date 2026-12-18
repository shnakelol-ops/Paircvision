// @vitest-environment jsdom
// Regression tests for the four PR #424 review findings (each fails on the code before the fix).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { IMAGE_MAX_BYTES, MUSIC_MAX_BYTES } from "./montage-plan";
import { MediaProbeError, probeImage, probeMusic, type Capabilities, type ProbedVideo, type RenderProgress } from "./montage-render";

if (typeof URL.createObjectURL !== "function") {
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
}
afterEach(cleanup);

const caps: Capabilities = {
  webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true },
  avcPortraitHardware: true, aacNative: true, userAgent: "test", deviceMemoryGb: 8, cores: 8,
};
const video = (sourceEnd: number): ProbedVideo => ({ kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd, hasAudio: true, audioCodec: "aac", thumbnail: null });
function engine(over: Partial<MakerEngine> = {}): MakerEngine {
  return {
    probe: async () => caps,
    probeVideo: async () => video(12),
    probeImage: async (file) => ({ kind: "image", width: 1080, height: 1080, thumbnail: null, file }),
    probeMusic: async (file) => ({ duration: 95, codec: "mp3", file }),
    previewFrame: async () => null,
    render: async () => { throw new Error("not used"); },
    playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }),
    cleanup: async () => 0,
    takeInterruptedRun: () => null,
    ...over,
  };
}
const mp4 = (name: string) => new File(["data"], name, { type: "video/mp4" });
async function addMedia(files: File[], expected = files.length) {
  fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files } });
  await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(expected));
}
const sized = (name: string, size: number) => {
  const file = new File(["x"], name);
  Object.defineProperty(file, "size", { value: size });
  const read = vi.fn(async () => new ArrayBuffer(1));
  Object.defineProperty(file, "arrayBuffer", { value: read });
  return { file, read };
};

describe("Finding 1: oversized images and music are rejected before they are copied into memory", () => {
  it("rejects an oversized image without reading it", async () => {
    const { file, read } = sized("huge.jpg", IMAGE_MAX_BYTES + 1);
    await expect(probeImage(file)).rejects.toBeInstanceOf(MediaProbeError);
    await expect(probeImage(file)).rejects.toThrow(/huge\.jpg.*limit for images/);
    expect(read).not.toHaveBeenCalled();
  });
  it("rejects oversized music without reading it", async () => {
    const { file, read } = sized("long.wav", MUSIC_MAX_BYTES + 1);
    await expect(probeMusic(file)).rejects.toThrow(/long\.wav.*limit for music/);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("Finding 2: Cancel is not offered while finishing or checking the MP4", () => {
  it("shows Cancel while encoding, then a clear message instead of Cancel", async () => {
    let report: (p: RenderProgress) => void = () => undefined;
    render(<MontageMakerScreen engine={engine({ render: (_req, onProgress, signal) => { report = onProgress; onProgress({ phase: "video", fraction: 0.4 }); return new Promise((_res, rej) => signal.addEventListener("abort", () => rej({ message: "Cancelled.", cancelled: true }))); } })} />);
    await addMedia([mp4("a.mp4")]);
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy());
    expect(screen.queryByTestId("no-cancel")).toBeNull();
    act(() => report({ phase: "finalising", fraction: 1 }));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.getByTestId("no-cancel").textContent).toMatch(/can't be cancelled/);
    expect(screen.getByRole("status").textContent).toContain("Finishing MP4");
    act(() => report({ phase: "verifying", fraction: 1 }));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Checking MP4");
  });
});

describe("Finding 3: the framing preview follows trim changes", () => {
  it("re-seeks to the middle of the new trim after the video has loaded", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await addMedia([mp4("a.mp4")]);
    fireEvent.click(screen.getByText("Edit"));
    const el = within(screen.getByTestId("framing-media")).getByTestId("framing-video") as HTMLVideoElement;
    let seeked = -1;
    Object.defineProperty(el, "readyState", { value: 4 });
    Object.defineProperty(el, "currentTime", { get: () => seeked, set: (v: number) => { seeked = v; } });
    fireEvent.change(screen.getByLabelText("Trim start"), { target: { value: "8" } });
    expect(seeked).toBeCloseTo(10); // 8..12
    fireEvent.change(screen.getByLabelText("Trim end"), { target: { value: "9" } });
    expect(seeked).toBeCloseTo(8.5); // 8..9
  });
});

describe("Finding 4 (V1.2 patch): over the limit is allowed while editing, never silently trimmed", () => {
  it("adds the second video whole, shows the excess, keeps the first video, and keeps Create disabled", async () => {
    let n = 0;
    render(<MontageMakerScreen engine={engine({ probeVideo: async () => video(n++ === 0 ? 119.9 : 10) })} />);
    await addMedia([mp4("a.mp4"), mp4("b.mp4")], 2);
    expect(screen.getByTestId("total").textContent).toContain("2:09.9");
    expect(screen.getByTestId("duration-status").textContent).toContain("0:09.9 over");
    expect(screen.queryByText(/not added|trimmed to the first/)).toBeNull();
    expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("is exportable again exactly when the total is back within 2:00", async () => {
    let n = 0;
    render(<MontageMakerScreen engine={engine({ probeVideo: async () => video(n++ === 0 ? 117.5 : 10) })} />);
    await addMedia([mp4("a.mp4"), mp4("b.mp4")]);
    expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(screen.getAllByTestId("item")[1]).getByText("Edit"));
    fireEvent.change(screen.getByLabelText("Trim end"), { target: { value: "2.5" } });
    expect(screen.getByTestId("total").textContent).toContain("2:00.0");
    expect(screen.queryByText(/the limit is 2:00\.0/)).toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
  });
});
