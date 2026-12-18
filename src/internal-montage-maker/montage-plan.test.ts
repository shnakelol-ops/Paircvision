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
  readMp4HeaderDuration,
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
  FIT,
  FORMATS,
  fillZoom,
  frameRect,
  maxZoom,
  panFraming,
  placeItem,
  resolveFraming,
  zoomFramingAt,
} from "./montage-plan";

const file = (name: string, size = 1000) => ({ name, size, type: "" }) as File;
const video = (id: string, start: number, end: number, extra: Partial<VideoItem> = {}): VideoItem => ({
  id, kind: "video", file: file(`${id}.mp4`), caption: "", width: 1080, height: 1920,
  sourceStart: 0, sourceEnd: 30, trimStart: start, trimEnd: end, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc", crop: NO_CROP, framing: FIT, ...extra,
});
const image = (id: string, seconds: number): ImageItem => ({ id, kind: "image", file: file(`${id}.jpg`), caption: "", width: 1080, height: 2340, seconds, crop: NO_CROP, framing: FIT });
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

describe("framing", () => {
  const formats = ["portrait", "square", "landscape"] as const;
  const sources: [number, number][] = [[1080, 1920], [1920, 1080], [1080, 2340], [1000, 1000], [3024, 4032]];
  const scaleOf = (r: { width: number; height: number }, w: number, h: number) => [r.width / w, r.height / h];

  it("Fit is exactly the old contain-fit", () => {
    for (const f of formats) for (const [w, h] of sources) {
      const { width: W, height: H } = FORMATS[f];
      expect(frameRect(w, h, W, H, FIT)).toEqual(containRect(w, h, W, H));
    }
  });

  it("Fill covers the whole frame, centred, in every output shape", () => {
    for (const f of formats) for (const [w, h] of sources) {
      const { width: W, height: H } = FORMATS[f];
      const r = frameRect(w, h, W, H, { ...FIT, mode: "fill" });
      expect(r.x).toBeLessThanOrEqual(0);
      expect(r.y).toBeLessThanOrEqual(0);
      expect(r.x + r.width).toBeGreaterThanOrEqual(W);
      expect(r.y + r.height).toBeGreaterThanOrEqual(H);
      expect(Math.abs(r.x * 2 + r.width - W)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.y * 2 + r.height - H)).toBeLessThanOrEqual(1);
    }
  });

  it("never stretches: one scale for width and height in every mode", () => {
    const modes = [FIT, { ...FIT, mode: "fill" as const }, { mode: "custom" as const, zoom: 2.7, x: 0.1, y: 0.9 }];
    for (const f of formats) for (const [w, h] of sources) for (const m of modes) {
      const { width: W, height: H } = FORMATS[f];
      const [sx, sy] = scaleOf(frameRect(w, h, W, H, m), w, h);
      expect(Math.abs(sx - sy) / sx).toBeLessThan(0.002);
    }
  });

  it("Custom clamps zoom to Fit..max and alignment to the edges", () => {
    const r = resolveFraming({ mode: "custom", zoom: 99, x: -3, y: 7 }, 1080, 2340, 1080, 1920);
    expect(r.zoom).toBe(maxZoom(1080, 2340, 1080, 1920));
    expect([r.x, r.y]).toEqual([0, 1]);
    expect(resolveFraming({ mode: "custom", zoom: 0.2, x: NaN, y: 0.5 }, 1080, 2340, 1080, 1920)).toEqual({ mode: "custom", zoom: 1, x: 0.5, y: 0.5 });
    expect(maxZoom(1920, 1080, 1080, 1920)).toBeGreaterThanOrEqual(fillZoom(1920, 1080, 1080, 1920));
  });

  it("Custom at the Fill zoom equals Fill; x/y = 0 and 1 pin the edges", () => {
    const z = fillZoom(1920, 1080, 1080, 1920);
    expect(frameRect(1920, 1080, 1080, 1920, { mode: "custom", zoom: z, x: 0.5, y: 0.5 })).toEqual(frameRect(1920, 1080, 1080, 1920, { ...FIT, mode: "fill" }));
    const left = frameRect(1920, 1080, 1080, 1920, { mode: "custom", zoom: z, x: 0, y: 0.5 });
    const right = frameRect(1920, 1080, 1080, 1920, { mode: "custom", zoom: z, x: 1, y: 0.5 });
    expect(left.x).toBe(0);
    expect(right.x + right.width).toBe(1080);
  });

  it("dragging moves the picture with the finger and stops at the edges", () => {
    const start = { mode: "fill" as const, zoom: 1, x: 0.5, y: 0.5 };
    const before = frameRect(1920, 1080, 1080, 1920, start);
    const moved = panFraming(start, 100, 0, 1920, 1080, 1080, 1920);
    expect(moved.mode).toBe("custom");
    expect(frameRect(1920, 1080, 1080, 1920, moved).x - before.x).toBeCloseTo(100, -0.5);
    expect(moved.y).toBe(0.5);
    expect(panFraming(start, 99999, 0, 1920, 1080, 1080, 1920).x).toBe(0);
    expect(panFraming(start, -99999, 0, 1920, 1080, 1080, 1920).x).toBe(1);
  });

  it("pinch zoom keeps the point under the fingers in place and never uncovers the frame edge", () => {
    const start = { mode: "custom" as const, zoom: 1.5, x: 0.4, y: 0.5 };
    const d0 = frameRect(1080, 2153, 1080, 1920, start);
    const ax = 700, ay = 900;
    const u = (ax - d0.x) / d0.width, v = (ay - d0.y) / d0.height;
    const z = zoomFramingAt(start, 1.6, ax, ay, 0, 0, 1080, 2153, 1080, 1920);
    const d1 = frameRect(1080, 2153, 1080, 1920, z);
    expect(z.zoom).toBeCloseTo(2.4);
    expect(d1.x + u * d1.width).toBeCloseTo(ax, -0.5);
    expect(d1.y + v * d1.height).toBeCloseTo(ay, -0.5);
    // Zooming through the Fit width (where media width = frame width) does not throw the picture to an edge.
    let f: typeof start = { mode: "custom", zoom: 1, x: 0.5, y: 0.5 };
    for (let i = 0; i < 20; i++) f = zoomFramingAt(f, 1.06, 540, 960, i % 2 ? 3 : -3, 0, 1080, 2153, 1080, 1920) as typeof start;
    expect(f.x).toBeGreaterThan(0.35);
    expect(f.x).toBeLessThan(0.65);
    const out = zoomFramingAt(f, 1, 0, 0, 99999, -99999, 1080, 2153, 1080, 1920);
    const r = frameRect(1080, 2153, 1080, 1920, out);
    expect(r.x).toBe(0);
    expect(r.y + r.height).toBe(1920);
  });

  it("placeItem applies the edge crop before framing", () => {
    const item = { width: 1080, height: 2340, crop: { ...NO_CROP, top: 0.1, bottom: 0.1 }, framing: { ...FIT, mode: "fill" as const } };
    const p = placeItem(item, 1080, 1920);
    expect(p.src).toEqual({ x: 0, y: 234, width: 1080, height: 1872 });
    expect(p.dest.width).toBeGreaterThanOrEqual(1080);
    expect(p.dest.height).toBeGreaterThanOrEqual(1920);
    expect(placeItem({ ...item, crop: NO_CROP, framing: FIT }, 1080, 1920).dest).toEqual(containRect(1080, 2340, 1080, 1920));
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
  it("requires media, titles text, and the two-minute limit", () => {
    expect(checkProject(project([])).map((p) => p.field)).toContain("items");
    const long = project([video("v", 0, 60), video("w", 0, 60), image("a", 2)]);
    expect(checkProject(long).find((p) => p.field === "duration")?.message).toContain("2:00.0");
    const exact = project([video("v", 0, 60), video("w", 0, 60)]);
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
    timestampsIncrease: true, audioCodec: "mp4a.40.2", audioDuration: 4.0, decodedSegments: 2, headerDuration: 4.02,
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

describe("MP4 header duration (truncated-duration regression)", () => {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(body, 8);
    return out;
  };
  const cat = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const mvhd = (timescale: number, duration: number, version = 0) => {
    const b = new Uint8Array(version ? 108 : 96);
    const v = new DataView(b.buffer);
    b[0] = version;
    if (version) { v.setUint32(20, timescale); v.setUint32(24, Math.floor(duration / 2 ** 32)); v.setUint32(28, duration >>> 0); }
    else { v.setUint32(12, timescale); v.setUint32(16, duration); }
    return box("mvhd", b);
  };
  const reader = (bytes: Uint8Array) => async (o: number, n: number) => bytes.slice(o, o + n);
  const file = (moov: Uint8Array | null, moovFirst = true) => {
    const ftyp = box("ftyp", new Uint8Array(16));
    const mdat = box("mdat", new Uint8Array(4096));
    return moov ? (moovFirst ? cat(ftyp, moov, mdat) : cat(ftyp, mdat, moov)) : cat(ftyp, mdat);
  };

  it.each([true, false])("reads mvhd duration with moov first=%s", async (first) => {
    const bytes = file(box("moov", cat(mvhd(1000, 58_100), box("trak", new Uint8Array(32)))), first);
    expect(await readMp4HeaderDuration(reader(bytes), bytes.length)).toBeCloseTo(58.1, 3);
  });

  it("reads 64-bit (version 1) mvhd", async () => {
    const bytes = file(box("moov", mvhd(90_000, 90_000 * 42, 1)));
    expect(await readMp4HeaderDuration(reader(bytes), bytes.length)).toBeCloseTo(42, 6);
  });

  it("is null when the header is missing", async () => {
    const bytes = file(null);
    expect(await readMp4HeaderDuration(reader(bytes), bytes.length)).toBeNull();
  });

  it("fails the output check when frames are complete but the header length is truncated", () => {
    const t = planTimeline(project([video("v", 0, 2), image("a", 2)]));
    const facts: OutputFacts = {
      videoCodec: "avc1.640028", displayWidth: 1080, displayHeight: 1920, duration: 4.02, videoPackets: 120, keyframes: 2,
      timestampsIncrease: true, audioCodec: "mp4a.40.2", audioDuration: 4.0, decodedSegments: 2, headerDuration: 1.5,
    };
    const header = evaluateOutput(facts, t, "portrait", true).find((c) => c.name === "Length in file header")!;
    expect(header.pass).toBe(false);
    expect(evaluateOutput({ ...facts, headerDuration: null }, t, "portrait", true).find((c) => c.name === "Length in file header")!.pass).toBe(false);
    expect(evaluateOutput({ ...facts, headerDuration: 4.01 }, t, "portrait", true).every((c) => c.pass)).toBe(true);
  });
});
