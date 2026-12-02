import { describe, expect, it } from "vitest";
import {
  FADE_SECONDS,
  MAX_MONTAGE_SECONDS,
  NO_CROP,
  OUTPUT_FPS,
  checkProject,
  clampCrop,
  containRect,
  cropSourceRect,
  emptyProject,
  encodeSize,
  evaluateOutput,
  formatClock,
  musicGainPoints,
  musicPasses,
  musicWindow,
  planTimeline,
  type ImageItem,
  type MontageProject,
  type OutputFacts,
  type VideoItem,
} from "./montage-plan";

const file = (name: string, size = 1000) => ({ name, size, type: "" }) as File;
const video = (id: string, start: number, end: number, extra: Partial<VideoItem> = {}): VideoItem => ({
  id, kind: "video", file: file(`${id}.mp4`), caption: "", width: 1080, height: 1920,
  sourceStart: 0, sourceEnd: 30, trimStart: start, trimEnd: end, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc", ...extra,
});
const image = (id: string, seconds: number): ImageItem => ({ id, kind: "image", file: file(`${id}.jpg`), caption: "", width: 1080, height: 2340, seconds, crop: NO_CROP });
const project = (items: MontageProject["items"], patch: Partial<MontageProject> = {}): MontageProject => ({ ...emptyProject(), items, ...patch });

describe("planTimeline", () => {
  it("orders opening title, items in list order, closing title on whole frames", () => {
    const p = project([image("a", 4), video("v", 1.5, 3.2), image("b", 2)], {
      opening: { enabled: true, text: "Hi", subtitle: "", seconds: 3 },
      closing: { enabled: true, text: "Bye", subtitle: "", seconds: 2 },
    });
    const t = planTimeline(p);
    expect(t.segments.map((s) => (s.kind === "title" ? s.which : s.itemId))).toEqual(["opening", "a", "v", "b", "closing"]);
    expect(t.segments.map((s) => s.frames)).toEqual([90, 120, 51, 60, 60]);
    expect(t.frames).toBe(381);
    expect(t.seconds).toBeCloseTo(381 / OUTPUT_FPS);
    const v = t.segments[2];
    expect(v.kind === "video" && v.sourceStart).toBe(1.5);
    expect(v.start).toBeCloseTo(7);
    expect(t.segments[4].start).toBeCloseTo(321 / 30);
  });

  it("supports image-only and video-only montages", () => {
    expect(planTimeline(project([image("a", 5)])).frames).toBe(150);
    expect(planTimeline(project([video("v", 0, 10), video("w", 2, 4)])).frames).toBe(360);
  });
});

describe("geometry", () => {
  it("contains without cropping in every output shape", () => {
    expect(containRect(1080, 2340, 1080, 1920)).toEqual({ x: 97, y: 0, width: 886, height: 1920 });
    expect(containRect(1920, 1080, 1080, 1920)).toEqual({ x: 0, y: 656, width: 1080, height: 608 });
    expect(containRect(1920, 1080, 1080, 1080)).toEqual({ x: 0, y: 236, width: 1080, height: 608 });
    expect(containRect(1080, 1920, 1920, 1080)).toEqual({ x: 656, y: 0, width: 608, height: 1080 });
  });

  it("crops only what was asked, clamped", () => {
    expect(cropSourceRect(1000, 2000, { top: 0.1, bottom: 0.2, left: 0, right: 0.4 })).toEqual({ x: 0, y: 200, width: 600, height: 1400 });
    expect(clampCrop({ top: -1, bottom: 0.9, left: Number.NaN, right: 0.2 })).toEqual({ top: 0, bottom: 0.45, left: 0, right: 0.2 });
  });

  it("encode size swaps only for the rotated portrait fallback", () => {
    expect(encodeSize("portrait", "native")).toEqual({ width: 1080, height: 1920 });
    expect(encodeSize("portrait", "rotated")).toEqual({ width: 1920, height: 1080 });
    expect(encodeSize("square", "native")).toEqual({ width: 1080, height: 1080 });
    expect(encodeSize("landscape", "native")).toEqual({ width: 1920, height: 1080 });
  });
});

describe("music", () => {
  const track = { file: file("song.mp3"), duration: 40, start: 10, loop: false };
  it("trims to the montage, or ends early without loop", () => {
    expect(musicWindow(track, 20)).toEqual({ remaining: 30, playSeconds: 20 });
    expect(musicWindow(track, 45)).toEqual({ remaining: 30, playSeconds: 30 });
    expect(musicWindow({ ...track, loop: true }, 45)).toEqual({ remaining: 30, playSeconds: 45 });
  });

  it("plays from the chosen start, then loops from the track's beginning, trimmed to the montage", () => {
    expect(musicPasses(track, 20)).toEqual([[0, 10, 20]]);
    expect(musicPasses(track, 45)).toEqual([[0, 10, 30]]);
    expect(musicPasses({ ...track, loop: true }, 95)).toEqual([[0, 10, 30], [30, 0, 40], [70, 0, 25]]);
    expect(musicPasses(track, 0)).toEqual([]);
  });

  it("fades in from silence and out to silence at the end of what plays", () => {
    expect(musicGainPoints(0.6, 20, true, true)).toEqual([[0, 0], [FADE_SECONDS, 0.6], [20 - FADE_SECONDS, 0.6], [20, 0]]);
    expect(musicGainPoints(0.6, 20, false, false)).toEqual([[0, 0.6], [20, 0.6]]);
    const short = musicGainPoints(1, 3, true, true);
    expect(short[1][0]).toBeCloseTo(1);
    expect(musicGainPoints(1, 0, true, true)).toEqual([]);
  });
});

describe("checkProject", () => {
  it("requires media, titles text, and the 60 s limit", () => {
    expect(checkProject(project([])).map((p) => p.field)).toContain("items");
    const long = project([video("v", 0, 30), video("w", 0, 30), image("a", 2)]);
    expect(checkProject(long).find((p) => p.field === "duration")?.message).toContain("1:00.0");
    const exact = project([video("v", 0, 30), video("w", 0, 30)]);
    expect(planTimeline(exact).seconds).toBe(MAX_MONTAGE_SECONDS);
    expect(checkProject(exact)).toEqual([]);
    const blank = project([image("a", 3)], { opening: { enabled: true, text: " ", subtitle: "", seconds: 3 } });
    expect(checkProject(blank).map((p) => p.field)).toEqual(["titles"]);
  });

  it("rejects oversize files and too-short trims", () => {
    const big = project([{ ...image("a", 3), file: file("huge.jpg", 30 * 1024 * 1024) }, video("v", 1, 1.2)]);
    expect(checkProject(big).map((p) => p.field)).toEqual(["a", "v"]);
  });
});

describe("evaluateOutput", () => {
  const t = planTimeline(project([video("v", 0, 2), image("a", 2)]));
  const good: OutputFacts = {
    videoCodec: "avc1.640028", displayWidth: 1080, displayHeight: 1920, duration: 4.02, videoPackets: 120, keyframes: 2,
    timestampsIncrease: true, audioCodec: "mp4a.40.2", audioDuration: 4.0, decodedSegments: 2,
  };
  it("passes a correct portrait AAC file", () => {
    expect(evaluateOutput(good, t, "portrait", true).every((c) => c.pass)).toBe(true);
  });
  it("fails wrong shape, missing frames, missing audio", () => {
    const failed = evaluateOutput({ ...good, displayWidth: 1920, displayHeight: 1080, videoPackets: 119, audioCodec: null, audioDuration: null }, t, "portrait", true).filter((c) => !c.pass).map((c) => c.name);
    expect(failed).toEqual(["1080×1920 Portrait 9:16", "Every frame encoded", "AAC audio", "Audio covers the video"]);
    expect(evaluateOutput({ ...good, displayWidth: 1080, displayHeight: 1080 }, t, "square", true).every((c) => c.pass)).toBe(true);
  });
  it("labels video-only output", () => {
    expect(evaluateOutput({ ...good, audioCodec: null, audioDuration: null }, t, "portrait", false).every((c) => c.pass)).toBe(true);
  });
});

it("formats clock time", () => {
  expect(formatClock(9)).toBe("0:09.0");
  expect(formatClock(83.44)).toBe("1:23.4");
});
