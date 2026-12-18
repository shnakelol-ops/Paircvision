// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPerfProbe, perfReportLines, CHECKPOINT_EVERY, SLOW_FRAME_MS } from "./montage-perf";
import { mixAudio, type RenderResult } from "./montage-render";
import { emptyProject, planTimeline, type MediaItem, type MontageProject } from "./montage-plan";
import { renderedSoundLines } from "./MontageMakerScreen";

afterEach(() => vi.unstubAllGlobals());

describe("performance probe", () => {
  it("accumulates per-phase time, counts slow frames and records checkpoints", () => {
    let clock = 0;
    const p = createPerfProbe(() => clock);
    p.beginVideo();
    p.add("draw", 5);
    p.add("draw", 7);
    p.add("encodeAddStill", 40);
    p.audioNode(44100);
    p.audioNode(44100);
    p.audioNode(48000);
    for (let i = 1; i <= CHECKPOINT_EVERY; i++) {
      clock += 10;
      p.frame(i % 2 ? "video" : "still", i === 7 ? SLOW_FRAME_MS + 1 : 10, i);
    }
    const s = p.summary();
    expect(s.ms.draw).toBe(12);
    expect(s.ms.encodeAddStill).toBe(40);
    expect(s.counts).toEqual({ videoFrames: 150, stillFrames: 150, motionFrames: 0, audioNodes: 3, slowFrames: 1 });
    expect(s.slowestFrameMs).toBe(SLOW_FRAME_MS + 1);
    expect(s.checkpoints).toEqual([[CHECKPOINT_EVERY, CHECKPOINT_EVERY * 10]]);
    expect(s.audioSampleRates).toEqual([44100, 48000]);
    p.dispose();
  });

  it("prints plain report lines", () => {
    const p = createPerfProbe();
    p.add("videoDecodeWait", 2500);
    const text = perfReportLines(p.summary()).join("\n");
    expect(text).toContain("waiting for decoded video 2.5 s");
    expect(text).toContain("Audio phase");
    expect(text).toContain("CPU pressure last seen: not reported");
    p.dispose();
  });
});

// ---- Is the project video volume really applied? A fake engine records the gain the mixer is given. ----
const video = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: "v1", kind: "video", file: new File([new Uint8Array(8)], "clip.mp4", { type: "video/mp4" }), caption: "", width: 1080, height: 1920,
  crop: { top: 0, bottom: 0, left: 0, right: 0 }, framing: { mode: "fit", zoom: 1, x: 0.5, y: 0.5 },
  sourceStart: 0, sourceEnd: 4, trimStart: 0, trimEnd: 4, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc", ...over,
} as MediaItem);

const piece = () => ({ duration: 1, sampleRate: 44100, length: 44100, numberOfChannels: 2, getChannelData: () => new Float32Array(44100) });

function fakes() {
  const gains: number[] = [];
  const starts: number[] = [];
  class Ctx {
    destination = {};
    createGain() { const node = { gain: { _v: 1, set value(v: number) { this._v = v; gains.push(v); }, get value() { return this._v; }, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; return node; }
    createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {} }; }
    createBuffer(ch: number, length: number, sampleRate: number) { const d = Array.from({ length: ch }, () => new Float32Array(length)); return { numberOfChannels: ch, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => d[c] }; }
    createBufferSource() { return { buffer: null, connect() {}, start: (when: number) => { starts.push(when); } }; }
    async startRendering() { return { fake: true }; }
  }
  vi.stubGlobal("OfflineAudioContext", Ctx);
  const mb = {
    StreamSource: class {},
    Input: class { async getPrimaryAudioTrack() { return { canDecode: async () => true }; } dispose() {} },
    AudioBufferSink: class { async *buffers() { yield { buffer: piece(), timestamp: 0 }; yield { buffer: piece(), timestamp: 1 }; } },
    ALL_FORMATS: [],
  };
  return { mb: mb as never, gains, starts };
}

describe("mixAudio", () => {
  it("applies the project's video volume to the original sound and reports that same value", async () => {
    const f = fakes();
    const project: MontageProject = { ...emptyProject(), items: [video()] };
    project.audio = { ...project.audio, videoVolume: 0.5, music: null };
    const notes: string[] = [];
    const perf = createPerfProbe();
    await mixAudio(f.mb, project, planTimeline(project), notes, () => undefined, () => undefined, perf);
    expect(f.gains[0]).toBe(0.5);
    expect(notes).toContain("Original sound kept for 1 video at 50%.");
    expect(f.starts).toEqual([0, 1]); // 1 s pieces are already block-sized: one source each, at the right times
    expect(perf.summary().counts.audioNodes).toBe(2);
    expect(perf.summary().audioSampleRates).toEqual([44100]);
    perf.dispose();
  });

  it("keeps full volume at 100% and says so", async () => {
    const f = fakes();
    const project: MontageProject = { ...emptyProject(), items: [video()] };
    project.audio = { ...project.audio, videoVolume: 1, music: null };
    const notes: string[] = [];
    await mixAudio(f.mb, project, planTimeline(project), notes, () => undefined, () => undefined);
    expect(f.gains[0]).toBe(1);
    expect(notes).toContain("Original sound kept for 1 video at 100%.");
  });
});

describe("report: sound as rendered", () => {
  const base = { videoVolume: 1, musicVolume: 0.5, musicName: null, fadeIn: true, fadeOut: true };
  const result = (r: typeof base) => ({ renderedAudio: r }) as unknown as RenderResult;
  it("shows the rendered values without a warning when nothing changed", () => {
    const lines = renderedSoundLines(result(base), { ...emptyProject().audio, videoVolume: 1, musicVolume: 0.5, music: null });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("video 100%");
  });
  it("flags when the slider was moved after the render (the 50% vs 100% case)", () => {
    const lines = renderedSoundLines(result(base), { ...emptyProject().audio, videoVolume: 0.5, musicVolume: 0.5, music: null });
    expect(lines[0]).toContain("video 100%");
    expect(lines[1]).toContain("changed after this render");
  });
});
