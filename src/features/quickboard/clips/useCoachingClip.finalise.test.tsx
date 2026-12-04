// @vitest-environment jsdom
//
// Regression coverage: Coaching Clips export must finalise its MediaRecorder MP4
// before Preview / Save / Share, give all three the same file, and on failure keep
// the original clip with a visible, non-blocking warning.

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const finalise = vi.hoisted(() => ({ impl: null as null | ((blob: Blob) => Promise<unknown>), calls: [] as Blob[] }));
vi.mock("../../shared/recordingFinaliser", async (orig) => {
  const actual = await orig<typeof import("../../shared/recordingFinaliser")>();
  return {
    ...actual,
    finaliseRecordedClip: (blob: Blob) => {
      finalise.calls.push(blob);
      return finalise.impl!(blob);
    },
  };
});

const exportSpies = vi.hoisted(() => ({ download: vi.fn(), share: vi.fn(async () => {}) }));
vi.mock("../../shared/mediaClipExport", async (orig) => {
  const actual = await orig<typeof import("../../shared/mediaClipExport")>();
  return {
    ...actual,
    getBestVideoMimeType: () => "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    canCaptureCanvasStream: () => true,
    downloadClipBlob: exportSpies.download,
    shareClipBlob: exportSpies.share,
  };
});

vi.mock("../export/board-png-export", () => ({
  exportBoardSetupAsPng: async () => new File([new Uint8Array([1, 2, 3])], "slide.png", { type: "image/png" }),
}));

import { FINALISE_WARNING_MESSAGE } from "../../shared/recordingFinaliser";
import type { TacticalPadLiteSurface } from "../../../engine/pixi/createTacticalPadLiteSurface";
import { useCoachingClip } from "./useCoachingClip";

class FakeMediaRecorder {
  state: "inactive" | "recording" = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["fragmented-mp4-bytes"], { type: "video/mp4" }) });
    this.onstop?.();
  }
}

const FINALISED = new Blob(["standard-mp4-bytes"], { type: "video/mp4" });
let createdUrls: Blob[] = [];
const fakeCtx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}) });

beforeEach(() => {
  vi.useFakeTimers();
  finalise.calls = [];
  createdUrls = [];
  exportSpies.download.mockClear();
  exportSpies.share.mockClear();
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 320, height: 200, close: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx as never);
  (HTMLCanvasElement.prototype as unknown as { captureStream: () => unknown }).captureStream = () => ({ getVideoTracks: () => [] });
  URL.createObjectURL = vi.fn((b: Blob) => {
    createdUrls.push(b);
    return `blob:test/${createdUrls.length}`;
  });
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const surface = { pausePlayback: () => {} } as unknown as TacticalPadLiteSurface;

async function renderAndExport() {
  const hook = renderHook(() => useCoachingClip());
  await act(async () => {
    await hook.result.current.captureSlide(surface, []);
  });
  expect(hook.result.current.slides).toHaveLength(1);
  let generating!: Promise<void>;
  await act(async () => {
    generating = hook.result.current.generateClip();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000); // one 5 s slide + stop margin
  });
  return { ...hook, generating };
}

describe("useCoachingClip — finalisation before preview/save/share", () => {
  it("stays in 'rendering' (Finalising video…) until finalised, then Preview/Save/Share use the finalised file", async () => {
    let release!: (v: unknown) => void;
    finalise.impl = () => new Promise((r) => (release = r));
    const { result, generating } = await renderAndExport();

    expect(finalise.calls).toHaveLength(1);
    expect(result.current.exportPhase).toBe("rendering");
    expect(result.current.exportFinalising).toBe(true);
    expect(result.current.exportUrl).toBeNull();
    // Save/Share are inert while finalising.
    act(() => result.current.saveClip());
    await act(async () => result.current.shareClip());
    expect(exportSpies.download).not.toHaveBeenCalled();
    expect(exportSpies.share).not.toHaveBeenCalled();

    await act(async () => {
      release({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 3, before: null, after: null });
      await generating;
    });
    expect(result.current.exportPhase).toBe("done");
    expect(result.current.exportFinalising).toBe(false);
    expect(result.current.exportWarning).toBeNull();
    expect(createdUrls.at(-1)).toBe(FINALISED); // preview <video> src

    act(() => result.current.saveClip());
    await act(async () => result.current.shareClip());
    expect(exportSpies.download).toHaveBeenCalledWith(FINALISED, expect.any(String), "paircvision-coaching-clip");
    expect(exportSpies.share).toHaveBeenCalledWith(expect.objectContaining({ blob: FINALISED }));
  });

  it("on failure keeps the original clip and shows a non-blocking warning", async () => {
    finalise.impl = async (blob) => ({ blob, status: "failed", error: "remux failed", elapsedMs: 3, before: null, after: null });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result, generating } = await renderAndExport();
    await act(async () => generating);

    expect(result.current.exportPhase).toBe("done");
    expect(result.current.exportError).toBeNull();
    expect(result.current.exportWarning).toBe(FINALISE_WARNING_MESSAGE);
    expect(createdUrls.at(-1)).toBe(finalise.calls[0]);
    act(() => result.current.saveClip());
    expect(exportSpies.download).toHaveBeenCalledWith(finalise.calls[0], expect.any(String), "paircvision-coaching-clip");
    expect(warn).toHaveBeenCalled();
  });
});
