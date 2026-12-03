// @vitest-environment jsdom
//
// Regression coverage: the live recorder (Tactical Slate, Tactical Play, Goal View)
// must finalise the MP4 before Preview / Save / Share, hand all three the SAME
// finalised file, block duplicate actions while finalising, and on failure keep the
// original recording with a visible warning (never a silent success).

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const finalise = vi.hoisted(() => ({ impl: null as null | ((blob: Blob) => Promise<unknown>), calls: [] as Blob[] }));
vi.mock("./recordingFinaliser", async (orig) => {
  const actual = await orig<typeof import("./recordingFinaliser")>();
  return {
    ...actual,
    finaliseRecordedClip: (blob: Blob) => {
      finalise.calls.push(blob);
      return finalise.impl!(blob);
    },
  };
});

const exportSpies = vi.hoisted(() => ({ download: vi.fn(), share: vi.fn(async () => {}) }));
vi.mock("./mediaClipExport", async (orig) => {
  const actual = await orig<typeof import("./mediaClipExport")>();
  return {
    ...actual,
    getBestVideoMimeType: () => "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    canCaptureCanvasStream: () => true,
    downloadClipBlob: exportSpies.download,
    shareClipBlob: exportSpies.share,
  };
});

import { FINALISE_WARNING_MESSAGE } from "./recordingFinaliser";
import { useCanvasRecorder } from "./useCanvasRecorder";

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: unknown, opts: { mimeType: string }) {
    this.mimeType = opts.mimeType;
    FakeMediaRecorder.instances.push(this);
  }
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

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const FINALISED = new Blob(["standard-mp4-bytes"], { type: "video/mp4" });
let createdUrls: Blob[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  FakeMediaRecorder.instances = [];
  finalise.calls = [];
  createdUrls = [];
  exportSpies.download.mockClear();
  exportSpies.share.mockClear();
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  URL.createObjectURL = vi.fn((b: Blob) => {
    createdUrls.push(b);
    return `blob:test/${createdUrls.length}`;
  });
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const canvas = { captureStream: () => ({ getVideoTracks: () => [], getTracks: () => [] }) } as unknown as HTMLCanvasElement;
  const onComplete = vi.fn();
  const hook = renderHook(() => useCanvasRecorder({ getCanvas: () => canvas, onComplete }));
  return { ...hook, onComplete };
}

async function recordThenStop(r: ReturnType<typeof setup>["result"]) {
  act(() => r.current.startCountdown());
  await act(async () => {
    vi.advanceTimersByTime(3000); // 3-2-1 countdown
  });
  expect(r.current.recordPhase).toBe("recording");
  act(() => r.current.stopRecording());
}

describe("useCanvasRecorder — finalisation before preview/save/share", () => {
  it("enters 'finalising' on stop and exposes nothing until finalisation completes", async () => {
    const pending = deferred<unknown>();
    finalise.impl = () => pending.promise;
    const { result, onComplete } = setup();
    await recordThenStop(result);

    expect(result.current.recordPhase).toBe("finalising");
    expect(result.current.recordBlob).toBeNull();
    expect(result.current.recordBlobUrl).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
    expect(finalise.calls).toHaveLength(1);
    expect(finalise.calls[0]!.type).toBe("video/mp4");

    await act(async () => pending.resolve({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 5, before: null, after: null }));
    expect(result.current.recordPhase).toBe("done");
    expect(result.current.recordFinaliseStatus).toBe("finalised");
    expect(result.current.recordFinaliseWarning).toBeNull();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("Preview, Save and Share all use the same finalised file", async () => {
    finalise.impl = async () => ({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 5, before: null, after: null });
    const { result } = setup();
    await recordThenStop(result);
    await act(async () => {});

    expect(result.current.recordBlob).toBe(FINALISED);
    expect(createdUrls.at(-1)).toBe(FINALISED); // the preview <video> src
    act(() => result.current.saveClip());
    await act(async () => result.current.shareClip());
    expect(exportSpies.download).toHaveBeenCalledWith(FINALISED, expect.any(String), "paircvision-clip");
    expect(exportSpies.share).toHaveBeenCalledWith(expect.objectContaining({ blob: FINALISED }));
  });

  it("blocks recording, saving and sharing while finalising", async () => {
    const pending = deferred<unknown>();
    finalise.impl = () => pending.promise;
    const { result } = setup();
    await recordThenStop(result);
    expect(result.current.recordPhase).toBe("finalising");

    act(() => result.current.startCountdown());
    await act(async () => result.current.startCountdownWithVoice());
    act(() => result.current.setRecordPhase("panel"));
    act(() => result.current.saveClip());
    await act(async () => result.current.shareClip());

    expect(result.current.recordPhase).toBe("finalising");
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(exportSpies.download).not.toHaveBeenCalled();
    expect(exportSpies.share).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 1, before: null, after: null }));
  });

  it("ignores a double Share tap while the first share is in flight", async () => {
    finalise.impl = async () => ({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 5, before: null, after: null });
    const sharing = deferred<void>();
    exportSpies.share.mockImplementationOnce(() => sharing.promise);
    const { result } = setup();
    await recordThenStop(result);
    await act(async () => {});

    let first!: Promise<void>;
    act(() => {
      first = result.current.shareClip();
      void result.current.shareClip();
    });
    expect(exportSpies.share).toHaveBeenCalledTimes(1);
    await act(async () => {
      sharing.resolve();
      await first;
    });
    expect(result.current.isSharing).toBe(false);
  });

  it("on failure keeps the original recording and shows a non-blocking warning", async () => {
    finalise.impl = async (blob) => ({ blob, status: "failed", error: "remux failed: boom", elapsedMs: 5, before: null, after: null });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result, onComplete } = setup();
    await recordThenStop(result);
    await act(async () => {});

    expect(result.current.recordPhase).toBe("done");
    expect(result.current.recordBlob).toBe(finalise.calls[0]);
    expect(result.current.recordFinaliseStatus).toBe("failed");
    expect(result.current.recordFinaliseWarning).toBe(FINALISE_WARNING_MESSAGE);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
    // Still usable: Save works with the original.
    act(() => result.current.saveClip());
    expect(exportSpies.download).toHaveBeenCalledWith(finalise.calls[0], expect.any(String), "paircvision-clip");
    warn.mockRestore();
  });

  it("a recording discarded while finalising is never published", async () => {
    const pending = deferred<unknown>();
    finalise.impl = () => pending.promise;
    const { result, onComplete } = setup();
    await recordThenStop(result);
    act(() => result.current.dismissRecord());
    await act(async () => pending.resolve({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 1, before: null, after: null }));
    expect(result.current.recordPhase).toBe("idle");
    expect(result.current.recordBlob).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("a new recording clears the previous clip's warning", async () => {
    finalise.impl = async (blob) => ({ blob, status: "failed", error: "x", elapsedMs: 1, before: null, after: null });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = setup();
    await recordThenStop(result);
    await act(async () => {});
    expect(result.current.recordFinaliseWarning).not.toBeNull();

    finalise.impl = async () => ({ blob: FINALISED, status: "finalised", error: null, elapsedMs: 1, before: null, after: null });
    await recordThenStop(result);
    await act(async () => {});
    expect(result.current.recordFinaliseWarning).toBeNull();
    expect(result.current.recordBlob).toBe(FINALISED);
  });
});
