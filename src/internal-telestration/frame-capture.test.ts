import { describe, expect, it, vi } from "vitest";
import { captureVideoFrame, FrameCaptureError } from "./frame-capture";

function fakeVideo(over: Partial<HTMLVideoElement> = {}) {
  return { videoWidth: 1920, videoHeight: 1080, readyState: 4, seeking: false, currentTime: 12.34, ...over } as HTMLVideoElement;
}
function fakeCanvas(pixel = [10, 20, 30]) {
  const drawImage = vi.fn();
  const ctx = { drawImage, getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([...pixel, 255]) })) };
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx) } as unknown as HTMLCanvasElement;
  return { canvas, drawImage, ctx };
}

describe("captureVideoFrame", () => {
  it("draws the decoded video at its native resolution, not the on-screen size", () => {
    const { canvas, drawImage } = fakeCanvas();
    const video = fakeVideo();
    const out = captureVideoFrame(video, () => canvas);
    expect(out.width).toBe(1920); expect(out.height).toBe(1080);
    expect(canvas.width).toBe(1920); expect(canvas.height).toBe(1080);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1920, 1080);
    expect(out.time).toBe(12.34);
    expect(out.looksBlank).toBe(false);
  });

  it("captures a portrait video at its own dimensions", () => {
    const { canvas } = fakeCanvas();
    const out = captureVideoFrame(fakeVideo({ videoWidth: 720, videoHeight: 1280 }), () => canvas);
    expect([out.width, out.height]).toEqual([720, 1280]);
  });

  it("flags an all-black decode without blocking it", () => {
    const { canvas } = fakeCanvas([0, 0, 0]);
    expect(captureVideoFrame(fakeVideo(), () => canvas).looksBlank).toBe(true);
  });

  it.each([
    ["no video", null, "no-video"],
    ["no picture yet", fakeVideo({ videoWidth: 0, videoHeight: 0 }), "no-dimensions"],
    ["not enough data", fakeVideo({ readyState: 1 }), "not-ready"],
    ["still seeking", fakeVideo({ seeking: true }), "seeking"],
  ])("refuses cleanly: %s", (_n, video, code) => {
    try { captureVideoFrame(video as HTMLVideoElement | null, () => fakeCanvas().canvas); throw new Error("should have thrown"); }
    catch (e) { expect(e).toBeInstanceOf(FrameCaptureError); expect((e as FrameCaptureError).code).toBe(code); expect((e as Error).message.length).toBeGreaterThan(10); }
  });

  it("reports a draw failure (e.g. a protected or detached video)", () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => { throw new Error("blocked"); } }) } as unknown as HTMLCanvasElement;
    expect(() => captureVideoFrame(fakeVideo(), () => canvas)).toThrowError(/couldn't read the video frame/);
  });
});
