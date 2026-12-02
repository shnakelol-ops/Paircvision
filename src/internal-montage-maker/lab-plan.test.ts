import { describe, expect, it } from "vitest";
import {
  IMAGE_MAX_BYTES,
  OUTPUT_FPS,
  ROTATED_TRANSFORM,
  VIDEO_MAX_BYTES,
  checkInputs,
  containRect,
  encodeSize,
  evaluateOutput,
  planTimeline,
  type OutputFacts,
} from "./lab-plan";

const file = (name: string, size: number) => {
  const f = new File(["x"], name);
  Object.defineProperty(f, "size", { value: size });
  return f;
};

describe("Montage Maker lab | timeline", () => {
  it("plans video (capped at 15 s) then two 4 s images in whole frames", () => {
    const t = planTimeline(0.2, 40);
    expect(t.segments.map((s) => [s.kind, s.start, s.frames])).toEqual([
      ["video", 0, 450],
      ["image1", 15, 120],
      ["image2", 19, 120],
    ]);
    expect(t.segments[0].sourceStart).toBe(0.2);
    expect(t.frames).toBe(690);
    expect(t.seconds).toBe(23);
  });

  it("uses the whole of a short video", () => {
    const t = planTimeline(0, 6.5);
    expect(t.segments[0].frames).toBe(6.5 * OUTPUT_FPS);
    expect(t.seconds).toBeCloseTo(14.5);
  });
});

describe("Montage Maker lab | layout", () => {
  it("fits landscape and tall portrait sources entirely inside 1080×1920", () => {
    expect(containRect(1600, 1000)).toEqual({ x: 0, y: 623, width: 1080, height: 675 });
    expect(containRect(1080, 2340)).toEqual({ x: 97, y: 0, width: 886, height: 1920 });
    expect(containRect(1080, 1920)).toEqual({ x: 0, y: 0, width: 1080, height: 1920 });
  });

  it("rotated fallback maps portrait corners onto the 1920×1080 encode canvas", () => {
    const [a, b, c, d, e, f] = ROTATED_TRANSFORM;
    const map = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];
    expect(map(0, 0)).toEqual([0, 1080]);
    expect(map(1080, 1920)).toEqual([1920, 0]);
    expect(encodeSize("rotated-landscape")).toEqual({ width: 1920, height: 1080 });
  });
});

describe("Montage Maker lab | input limits", () => {
  it("asks for all three files and enforces the conservative size limits", () => {
    expect(checkInputs({ video: null, image1: null, image2: null }).map((p) => p.field)).toEqual(["video", "image1", "image2"]);
    const ok = { video: file("v.mp4", 5e6), image1: file("a.png", 1e6), image2: file("b.jpg", 1e6) };
    expect(checkInputs(ok)).toEqual([]);
    expect(checkInputs({ ...ok, video: file("v.mp4", VIDEO_MAX_BYTES + 1) })[0].field).toBe("video");
    expect(checkInputs({ ...ok, image2: file("b.jpg", IMAGE_MAX_BYTES + 1) })[0].field).toBe("image2");
  });
});

describe("Montage Maker lab | verification", () => {
  const timeline = planTimeline(0, 10);
  const good: OutputFacts = {
    videoCodec: "avc1.640028", displayWidth: 1080, displayHeight: 1920, duration: timeline.seconds + 0.04,
    videoPackets: timeline.frames, keyframes: 3, timestampsIncrease: true, audioCodec: "mp4a.40.2", decodedSegments: 3,
  };

  it("passes a correct portrait H.264 + AAC output", () => {
    expect(evaluateOutput(good, timeline, true).every((c) => c.pass)).toBe(true);
  });

  it("fails wrong size, missing frames, missing audio and a non-H.264 codec", () => {
    const failed = (f: Partial<OutputFacts>, audio = true) =>
      evaluateOutput({ ...good, ...f }, timeline, audio).filter((c) => !c.pass).map((c) => c.name);
    expect(failed({ displayWidth: 720, displayHeight: 1280 })).toEqual(["1080×1920 portrait"]);
    expect(failed({ videoPackets: timeline.frames - 1 })).toEqual(["Every frame encoded"]);
    expect(failed({ audioCodec: null })).toEqual(["AAC audio"]);
    expect(failed({ videoCodec: "vp09.00.10.08" })).toEqual(["H.264 video"]);
    expect(failed({ duration: timeline.seconds + 1 })).toEqual(["Expected length"]);
  });

  it("accepts a clearly labelled video-only output when no AAC encoder exists", () => {
    const checks = evaluateOutput({ ...good, audioCodec: null }, timeline, false);
    expect(checks.every((c) => c.pass)).toBe(true);
    expect(checks.map((c) => c.name)).toContain("Video-only (no AAC encoder)");
  });
});
