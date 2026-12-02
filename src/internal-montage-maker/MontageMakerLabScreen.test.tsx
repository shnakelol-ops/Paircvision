// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MontageMakerLabScreen, { chooseLayout, type LabEngine } from "./MontageMakerLabScreen";
import { planTimeline } from "./lab-plan";
import type { Capabilities, RenderResult } from "./lab-render";

const caps = (over: Partial<Capabilities> = {}): Capabilities => ({
  webCodecs: true, audioEncoderApi: true, offlineAudio: true, avcPortrait: true, avcLandscape: true,
  avc720Portrait: true, avcPortraitHardware: true, aacNative: true, userAgent: "test", deviceMemoryGb: 8, cores: 8, ...over,
});

const result = (): RenderResult => {
  const timeline = planTimeline(0, 10);
  return {
    blob: new Blob(["mp4"], { type: "video/mp4" }), timeline, layout: "portrait", audioIncluded: true,
    audioNote: "Original aac audio kept", encoderConfig: "avc1.640028 1080×1920",
    source: { width: 1920, height: 1080, rotation: 0, codec: "avc", audioCodec: "aac", seconds: 10 },
    images: [{ width: 1600, height: 1000 }, { width: 1080, height: 2340 }],
    timings: { readMs: 10, videoMs: 1000, audioMs: 100, finaliseMs: 10, verifyMs: 50, totalMs: 1170 },
    heapPeakBytes: null, checks: [{ name: "H.264 video", pass: true, detail: "avc1.640028" }],
  };
};

const pickAll = () => {
  fireEvent.change(screen.getByLabelText("1. Video"), { target: { files: [new File(["v"], "slate.mp4", { type: "video/mp4" })] } });
  fireEvent.change(screen.getByLabelText("2. Image 1"), { target: { files: [new File(["a"], "stats.png", { type: "image/png" })] } });
  fireEvent.change(screen.getByLabelText("3. Image 2"), { target: { files: [new File(["b"], "note.jpg", { type: "image/jpeg" })] } });
};

afterEach(cleanup);

describe("Montage Maker lab | screen", () => {
  it("shows encoder capabilities and enables Create MP4 only after all three files are chosen", async () => {
    const engine: LabEngine = { probe: vi.fn(async () => caps()), render: vi.fn() };
    render(<MontageMakerLabScreen engine={engine} />);
    expect(within(await screen.findByTestId("capabilities")).getByText(/AAC encoder \(native\): yes/)).toBeTruthy();
    const create = screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    pickAll();
    expect(create.disabled).toBe(false);
  });

  it("renders with AAC, then shows verification, Save MP4 and the report", async () => {
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const render_ = vi.fn(async () => result());
    render(<MontageMakerLabScreen engine={{ probe: async () => caps(), render: render_ }} />);
    await screen.findByText(/Audio: AAC track included/);
    pickAll();
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    expect(await screen.findByText("Finished MP4 — verified")).toBeTruthy();
    expect(render_).toHaveBeenCalledWith(expect.objectContaining({ layout: "portrait", withAudio: true }), expect.any(Function), expect.any(AbortSignal));
    expect(screen.getByRole("button", { name: "Save MP4" })).toBeTruthy();
    expect(screen.getByText(/PASS H.264 video/)).toBeTruthy();
  });

  it("labels a video-only export when the phone has no native AAC encoder", async () => {
    const render_ = vi.fn(async () => result());
    render(<MontageMakerLabScreen engine={{ probe: async () => caps({ aacNative: false }), render: render_ }} />);
    expect(await screen.findByText(/Video-only export — this phone has no native AAC encoder/)).toBeTruthy();
    pickAll();
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(render_).toHaveBeenCalledWith(expect.objectContaining({ withAudio: false }), expect.any(Function), expect.any(AbortSignal)));
  });

  it("shows a render failure without a result", async () => {
    const engine: LabEngine = { probe: async () => caps(), render: async () => { throw new Error("NotReadableError: gone"); } };
    render(<MontageMakerLabScreen engine={engine} />);
    await screen.findByText(/Audio: AAC track included/);
    pickAll();
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    expect((await screen.findByRole("alert")).textContent).toContain("NotReadableError");
    expect(screen.queryByText(/Finished MP4/)).toBeNull();
  });
});

describe("Montage Maker lab | layout choice", () => {
  it("uses the rotated landscape fallback only when portrait 1080×1920 is refused", () => {
    expect(chooseLayout(caps(), null)).toBe("portrait");
    expect(chooseLayout(caps({ avcPortrait: false }), null)).toBe("rotated-landscape");
    expect(chooseLayout(caps(), "rotated")).toBe("rotated-landscape");
  });
});
