// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createChunkScheduler } from "./montage-audio-chunks";

const makeBuf = (sr: number, n: number, fill: (i: number) => number, ch = 2) => {
  const d = Array.from({ length: ch }, () => Float32Array.from({ length: n }, (_, i) => fill(i)));
  return { sampleRate: sr, length: n, numberOfChannels: ch, duration: n / sr, getChannelData: (c: number) => d[c] } as unknown as AudioBuffer;
};

function target() {
  const started: { at: number; data: Float32Array; ch: number; sr: number }[] = [];
  const ctx = {
    createBuffer: (ch: number, length: number, sr: number) => { const d = Array.from({ length: ch }, () => new Float32Array(length)); return { numberOfChannels: ch, length, sampleRate: sr, getChannelData: (c: number) => d[c] } as unknown as AudioBuffer; },
    createBufferSource: () => { const n = { buffer: null as AudioBuffer | null, connect() {}, start(at: number) { started.push({ at, data: n.buffer!.getChannelData(0), ch: n.buffer!.numberOfChannels, sr: n.buffer!.sampleRate }); } }; return n as unknown as AudioBufferSourceNode; },
  };
  return { ctx, started };
}

describe("createChunkScheduler", () => {
  it("joins contiguous pieces into one source with the same samples in the same order", () => {
    const { ctx, started } = target();
    const s = createChunkScheduler(ctx, {} as AudioNode, 10);
    const sr = 1000;
    for (let i = 0; i < 20; i++) s.add(makeBuf(sr, 100, (k) => i * 100 + k), 5 + i * 0.1, 0, 0.1);
    s.flush();
    expect(started).toHaveLength(1);
    expect(started[0].at).toBe(5);
    expect(started[0].data.length).toBe(2000);
    expect(Array.from(started[0].data.slice(0, 3))).toEqual([0, 1, 2]);
    expect(started[0].data[1999]).toBe(1999);
  });

  it("starts a new source about every target length", () => {
    const { ctx, started } = target();
    const s = createChunkScheduler(ctx, {} as AudioNode, 1);
    for (let i = 0; i < 30; i++) s.add(makeBuf(1000, 100, () => 0.1), i * 0.1, 0, 0.1);
    s.flush();
    expect(started.length).toBe(3);
    expect(s.scheduled).toBe(3);
    expect(started.map((x) => x.at)).toEqual([0, expect.closeTo(1, 6), expect.closeTo(2, 6)]);
  });

  it("keeps gaps: a piece that does not follow on starts its own source at its own time", () => {
    const { ctx, started } = target();
    const s = createChunkScheduler(ctx, {} as AudioNode, 10);
    s.add(makeBuf(1000, 100, () => 1), 0, 0, 0.1);
    s.add(makeBuf(1000, 100, () => 2), 3, 0, 0.1);
    s.flush();
    expect(started.map((x) => x.at)).toEqual([0, 3]);
  });

  it("trims with offset and duration like AudioBufferSourceNode.start(when, offset, dur)", () => {
    const { ctx, started } = target();
    const s = createChunkScheduler(ctx, {} as AudioNode);
    s.add(makeBuf(1000, 100, (k) => k), 2, 0.02, 0.05);
    s.flush();
    expect(started[0].data.length).toBe(50);
    expect(started[0].data[0]).toBe(20);
    expect(started[0].data[49]).toBe(69);
  });

  it("does not join pieces with different sample rates or channel counts", () => {
    const { ctx, started } = target();
    const s = createChunkScheduler(ctx, {} as AudioNode, 10);
    s.add(makeBuf(1000, 100, () => 1), 0, 0, 0.1);
    s.add(makeBuf(2000, 200, () => 1), 0.1, 0, 0.1);
    s.add(makeBuf(2000, 200, () => 1, 1), 0.2, 0, 0.1);
    s.flush();
    expect(started.map((x) => [x.sr, x.ch])).toEqual([[1000, 2], [2000, 2], [2000, 1]]);
  });

  it("ignores empty pieces", () => {
    const { ctx, started } = target();
    const s = createChunkScheduler(ctx, {} as AudioNode);
    s.add(makeBuf(1000, 100, () => 1), 0, 0.1, 0.1);
    s.flush();
    expect(started).toHaveLength(0);
  });
});
