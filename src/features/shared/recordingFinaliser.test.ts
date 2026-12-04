// @vitest-environment node
//
// Permanent regression coverage for the P0 Samsung "shared video shows ~3 s and
// repeats" defect: Chrome MediaRecorder MP4s are fragmented and their header
// declares only the first fragment. See recordingFinaliser.ts.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as mediabunny from "mediabunny";

import {
  PositionedPartsSink,
  finaliseRecordedClip,
  summariseMp4,
  verifyFinalisedMp4,
  type Mp4Summary,
} from "./recordingFinaliser";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url));
const SAMSUNG_SHAPE = "fragmented-h264-aac-samsung-shape.mp4";
const CHROME_RECORDING = "fragmented-chrome-mediarecorder-vp9-opus.mp4";

function mp4Blob(name: string): Blob {
  return new Blob([fixture(name)], { type: "video/mp4" });
}

type PacketRecord = { timestamp: number; duration: number; type: string; bytes: string };

async function readPackets(blob: Blob) {
  const input = new mediabunny.Input({ source: new mediabunny.BlobSource(blob), formats: [mediabunny.MP4] });
  const out: { kind: string; codec: string | null; width?: number; height?: number; packets: PacketRecord[] }[] = [];
  for (const track of await input.getTracks()) {
    const packets: PacketRecord[] = [];
    const sink = new mediabunny.EncodedPacketSink(track);
    for await (const p of sink.packets()) {
      packets.push({
        timestamp: Math.round(p.timestamp * 1e6),
        duration: Math.round(p.duration * 1e6),
        type: p.type,
        bytes: Buffer.from(p.data).toString("base64"),
      });
    }
    const entry: (typeof out)[number] = { kind: track.type, codec: await track.getCodecParameterString(), packets };
    if (track.isVideoTrack()) {
      entry.width = track.codedWidth;
      entry.height = track.codedHeight;
    }
    out.push(entry);
  }
  input.dispose();
  return out;
}

describe("recording finaliser — defect reproduction", () => {
  it("the Samsung-shaped recording header claims 3.397 s while the media runs 6.2 s (the confirmed defect)", async () => {
    const s = (await summariseMp4(mp4Blob(SAMSUNG_SHAPE)))!;
    expect(s.fragmented).toBe(true);
    expect(s.fragmentCount).toBe(2);
    expect(s.movieDurationSeconds).toBe(0);
    const video = s.tracks.find((t) => t.handler === "vide")!;
    expect(video.headerDurationSeconds).toBeCloseTo(3.397, 3);
    expect(video.mediaDurationSeconds).toBeGreaterThan(6.1);
    expect(video.mediaDurationSeconds).toBeLessThan(6.3);
    expect(s.tracks.map((t) => t.handler).sort()).toEqual(["soun", "vide"]);
  });

  it("a real Chromium MediaRecorder MP4 has the same defect", async () => {
    const s = (await summariseMp4(mp4Blob(CHROME_RECORDING)))!;
    expect(s.fragmented).toBe(true);
    expect(s.movieDurationSeconds).toBe(0);
    const video = s.tracks.find((t) => t.handler === "vide")!;
    expect(video.mediaDurationSeconds).toBeGreaterThan(4.9);
    expect(video.headerDurationSeconds).toBeLessThan(video.mediaDurationSeconds - 1);
  });
});

describe("recording finaliser — successful remux", () => {
  for (const name of [SAMSUNG_SHAPE, CHROME_RECORDING]) {
    it(`${name}: produces a standard MP4 whose headers state the real duration`, async () => {
      const source = mp4Blob(name);
      const result = await finaliseRecordedClip(source);
      expect(result.status).toBe("finalised");
      expect(result.error).toBeNull();
      expect(result.blob).not.toBe(source);
      expect(result.blob.type).toBe("video/mp4");

      const before = result.before!;
      const after = (await summariseMp4(result.blob))!;
      expect(after.fragmented).toBe(false);
      expect(after.fragmentCount).toBe(0);
      const media = Math.max(...before.tracks.map((t) => t.mediaDurationSeconds));
      expect(after.movieDurationSeconds).toBeCloseTo(media, 1);
      for (const t of after.tracks) expect(t.headerDurationSeconds).toBeCloseTo(t.mediaDurationSeconds, 1);
      // Same tracks, same samples, same bytes — a copy, not a re-encode.
      expect(after.tracks.map((t) => [t.handler, t.sampleCount, t.sampleBytes]).sort()).toEqual(
        before.tracks.map((t) => [t.handler, t.sampleCount, t.sampleBytes]).sort(),
      );
    });

    it(`${name}: preserves every packet's bytes, timestamp, duration, codec, resolution and the audio track`, async () => {
      const source = mp4Blob(name);
      const result = await finaliseRecordedClip(source);
      const [src, out] = await Promise.all([readPackets(source), readPackets(result.blob)]);
      expect(out.map((t) => t.kind).sort()).toEqual(["audio", "video"]);
      expect(out.length).toBe(src.length);
      for (const s of src) {
        const o = out.find((t) => t.kind === s.kind)!;
        expect(o.codec).toBe(s.codec);
        expect(o.width).toBe(s.width);
        expect(o.height).toBe(s.height);
        expect(o.packets.length).toBe(s.packets.length);
        // Encoded bytes and key/delta flags are identical, packet for packet (no re-encode).
        expect(o.packets.map((p) => [p.type, p.bytes])).toEqual(s.packets.map((p) => [p.type, p.bytes]));
        // Every presentation timestamp survives within one tick of the output
        // timescale (Mediabunny writes variable-frame-rate video at 1/57600 s):
        // ≤ 17.4 µs, ~0.05% of a 30 fps frame, with no drift across the clip.
        const tickUs = 1e6 / 57600;
        o.packets.forEach((p, i) => {
          expect(Math.abs(p.timestamp - s.packets[i]!.timestamp)).toBeLessThanOrEqual(tickUs);
        });
        // Each output duration is the real gap to the next sample. (Chrome's
        // fragments label the last sample of a fragment with a guessed 1/30 s
        // even when the next fragment starts later; the remux writes the true
        // gap, so durations and timestamps agree.)
        const byTime = [...o.packets].sort((a, b) => a.timestamp - b.timestamp);
        for (let i = 0; i < byTime.length - 1; i += 1) {
          expect(Math.abs(byTime[i]!.duration - (byTime[i + 1]!.timestamp - byTime[i]!.timestamp))).toBeLessThanOrEqual(2 * tickUs);
        }
      }
      // Timestamps strictly increase for video — no repeated sequence.
      const video = out.find((t) => t.kind === "video")!.packets.map((p) => p.timestamp).sort((a, b) => a - b);
      for (let i = 1; i < video.length; i += 1) expect(video[i]).toBeGreaterThan(video[i - 1]!);
    });
  }

  it("is idempotent: a finalised file is left as-is", async () => {
    const first = await finaliseRecordedClip(mp4Blob(SAMSUNG_SHAPE));
    const second = await finaliseRecordedClip(first.blob);
    expect(second.status).toBe("not-needed");
    expect(second.blob).toBe(first.blob);
  });

  it("leaves WebM untouched (WebM duration repair is out of scope)", async () => {
    const webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0])], { type: "video/webm" });
    let loaded = false;
    const result = await finaliseRecordedClip(webm, {
      loadEngine: async () => {
        loaded = true;
        return mediabunny;
      },
    });
    expect(result.status).toBe("not-needed");
    expect(result.blob).toBe(webm);
    expect(loaded).toBe(false);
  });
});

describe("recording finaliser — failure recovery keeps the original and reports it", () => {
  it("engine fails to load → original recording, status failed, reason given", async () => {
    const source = mp4Blob(SAMSUNG_SHAPE);
    const result = await finaliseRecordedClip(source, {
      loadEngine: () => Promise.reject(new Error("chunk load failed")),
    });
    expect(result.status).toBe("failed");
    expect(result.blob).toBe(source);
    expect(result.error).toMatch(/chunk load failed/);
  });

  it("remux throws mid-way → original recording, status failed", async () => {
    const source = mp4Blob(CHROME_RECORDING);
    const broken = {
      ...mediabunny,
      Conversion: {
        init: async () => ({
          isValid: true,
          discardedTracks: [],
          execute: () => Promise.reject(new Error("out of memory")),
        }),
      },
    } as unknown as typeof mediabunny;
    const result = await finaliseRecordedClip(source, { loadEngine: async () => broken });
    expect(result.status).toBe("failed");
    expect(result.blob).toBe(source);
    expect(result.error).toMatch(/out of memory/);
  });

  it("remux would drop a track (e.g. audio) → refuses, keeps original", async () => {
    const source = mp4Blob(SAMSUNG_SHAPE);
    const dropping = {
      ...mediabunny,
      Conversion: {
        init: async () => ({
          isValid: true,
          discardedTracks: [{ track: { type: "audio" }, reason: "unknown_source_codec" }],
          execute: () => Promise.resolve(),
        }),
      },
    } as unknown as typeof mediabunny;
    const result = await finaliseRecordedClip(source, { loadEngine: async () => dropping });
    expect(result.status).toBe("failed");
    expect(result.blob).toBe(source);
    expect(result.error).toMatch(/audio/);
  });

  it("truncated recording labelled MP4 → never silently reported as finalised", async () => {
    const bytes = fixture(SAMSUNG_SHAPE);
    const truncated = new Blob([bytes.subarray(0, Math.floor(bytes.length * 0.6))], { type: "video/mp4" });
    const result = await finaliseRecordedClip(truncated);
    expect(result.status).not.toBe("finalised");
    if (result.status === "failed") expect(result.blob).toBe(truncated);
  });

  it("garbage labelled MP4 → failed with the original kept", async () => {
    const junk = new Blob([new Uint8Array(64).fill(7)], { type: "video/mp4" });
    const result = await finaliseRecordedClip(junk);
    expect(result.status).toBe("failed");
    expect(result.blob).toBe(junk);
  });
});

describe("PositionedPartsSink (streamed remux output)", () => {
  const bytesOf = async (sink: PositionedPartsSink) => [...new Uint8Array(await sink.toBlob("video/mp4").arrayBuffer())];

  it("appends sequential writes and copies the caller's buffer", async () => {
    const sink = new PositionedPartsSink();
    const reused = new Uint8Array([1, 2, 3]);
    sink.write(reused, 0);
    reused.set([9, 9, 9]); // writer may reuse its buffer
    sink.write(new Uint8Array([4, 5]), 3);
    expect(sink.size).toBe(5);
    expect(await bytesOf(sink)).toEqual([1, 2, 3, 4, 5]);
  });

  it("back-patches bytes already written, across part boundaries (e.g. the mdat size)", async () => {
    const sink = new PositionedPartsSink();
    sink.write(new Uint8Array([0, 0, 0, 0]), 0);
    sink.write(new Uint8Array([5, 6, 7, 8]), 4);
    sink.write(new Uint8Array([1, 2, 3]), 2); // spans parts 1 and 2
    expect(await bytesOf(sink)).toEqual([0, 0, 1, 2, 3, 6, 7, 8]);
  });

  it("handles a patch that runs past the current end, and gaps", async () => {
    const sink = new PositionedPartsSink();
    sink.write(new Uint8Array([1, 1]), 0);
    sink.write(new Uint8Array([2, 2, 2]), 1);
    sink.write(new Uint8Array([3]), 6);
    expect(await bytesOf(sink)).toEqual([1, 2, 2, 2, 0, 0, 3]);
  });
});

describe("verifyFinalisedMp4", () => {
  const track = (over: Partial<Mp4Summary["tracks"][number]> = {}) => ({
    trackId: 1,
    handler: "vide",
    timescale: 30000,
    sampleCount: 186,
    sampleBytes: 1000,
    mediaDurationSeconds: 6.2,
    headerDurationSeconds: 6.2,
    ...over,
  });
  const summary = (over: Partial<Mp4Summary> = {}, t = track()): Mp4Summary => ({
    fragmented: false,
    fragmentCount: 0,
    movieDurationSeconds: 6.2,
    tracks: [t],
    ...over,
  });
  const before = summary({ fragmented: true, fragmentCount: 2, movieDurationSeconds: 0 }, track({ headerDurationSeconds: 3.397 }));

  it("accepts a faithful standard copy", () => {
    expect(verifyFinalisedMp4(before, summary())).toBeNull();
  });
  it("rejects output that is still fragmented", () => {
    expect(verifyFinalisedMp4(before, summary({ fragmented: true }))).toMatch(/fragmented/);
  });
  it("rejects a header that still under-reports the duration (the defect)", () => {
    expect(verifyFinalisedMp4(before, summary({}, track({ headerDurationSeconds: 3.397 })))).toMatch(/header duration/);
    expect(verifyFinalisedMp4(before, summary({ movieDurationSeconds: 0 }))).toMatch(/movie duration/);
  });
  it("rejects lost frames, re-encoded bytes, changed duration or a lost track", () => {
    expect(verifyFinalisedMp4(before, summary({}, track({ sampleCount: 185 })))).toMatch(/sample count/);
    expect(verifyFinalisedMp4(before, summary({}, track({ sampleBytes: 999 })))).toMatch(/not a lossless copy/);
    expect(verifyFinalisedMp4(before, summary({}, track({ mediaDurationSeconds: 3.4, headerDurationSeconds: 3.4 })))).toMatch(/media duration/);
    expect(verifyFinalisedMp4(summary({ tracks: [track(), track({ trackId: 2, handler: "soun" })] }), summary())).toMatch(/track count/);
  });
});
