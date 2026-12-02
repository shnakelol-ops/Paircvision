// MM0.5 Samsung feasibility harness — local mixed-media render (one video +
// two images → one 1080×1920 H.264 MP4) with Mediabunny 1.40.0 / WebCodecs.
// Ported from the audit spike. Nothing is uploaded; the picked files are read
// into memory once (conservative size limits in lab-plan.ts) so a gallery file
// cannot become unreadable halfway through the render.

import {
  AUDIO_BITRATE,
  AUDIO_CHANNELS,
  AUDIO_SAMPLE_RATE,
  OUTPUT_FPS,
  OUTPUT_HEIGHT,
  OUTPUT_WIDTH,
  ROTATED_TRANSFORM,
  VIDEO_BITRATE,
  containRect,
  encodeSize,
  evaluateOutput,
  planTimeline,
  type EncodeLayout,
  type OutputFacts,
  type Timeline,
  type VerifyCheck,
} from "./lab-plan";

type Mediabunny = typeof import("mediabunny");

let engine: Promise<Mediabunny> | null = null;
function loadEngine(): Promise<Mediabunny> {
  engine ??= import("mediabunny").catch((err) => {
    engine = null;
    throw err;
  });
  return engine;
}

export interface Capabilities {
  webCodecs: boolean;
  audioEncoderApi: boolean;
  offlineAudio: boolean;
  avcPortrait: boolean;
  avcLandscape: boolean;
  avc720Portrait: boolean;
  /** VideoEncoder.isConfigSupported with prefer-hardware at 1080×1920 (null = could not ask). */
  avcPortraitHardware: boolean | null;
  aacNative: boolean;
  userAgent: string;
  deviceMemoryGb: number | null;
  cores: number | null;
}

export async function probeCapabilities(): Promise<Capabilities> {
  const mb = await loadEngine();
  const g = globalThis as unknown as Record<string, unknown>;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const safe = async (p: () => Promise<boolean>) => p().catch(() => false);
  let avcPortraitHardware: boolean | null = null;
  const VE = g.VideoEncoder as { isConfigSupported?: (c: unknown) => Promise<{ supported?: boolean }> } | undefined;
  if (VE?.isConfigSupported) {
    avcPortraitHardware = await VE.isConfigSupported({
      codec: "avc1.640028", width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, bitrate: VIDEO_BITRATE,
      framerate: OUTPUT_FPS, hardwareAcceleration: "prefer-hardware",
    }).then((r) => !!r.supported, () => null);
  }
  return {
    webCodecs: typeof g.VideoEncoder === "function" && typeof g.VideoDecoder === "function",
    audioEncoderApi: typeof g.AudioEncoder === "function",
    offlineAudio: typeof g.OfflineAudioContext === "function",
    avcPortrait: await safe(() => mb.canEncodeVideo("avc", { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, bitrate: VIDEO_BITRATE })),
    avcLandscape: await safe(() => mb.canEncodeVideo("avc", { width: OUTPUT_HEIGHT, height: OUTPUT_WIDTH, bitrate: VIDEO_BITRATE })),
    avc720Portrait: await safe(() => mb.canEncodeVideo("avc", { width: 720, height: 1280, bitrate: 4_000_000 })),
    avcPortraitHardware,
    aacNative: await safe(() => mb.canEncodeAudio("aac", { numberOfChannels: AUDIO_CHANNELS, sampleRate: AUDIO_SAMPLE_RATE, bitrate: AUDIO_BITRATE })),
    userAgent: navigator.userAgent,
    deviceMemoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    cores: typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
  };
}

export type RenderPhase = "reading" | "video" | "audio" | "finalising" | "verifying";
export interface RenderProgress { phase: RenderPhase; fraction: number }

export interface RenderRequest {
  video: File;
  image1: File;
  image2: File;
  layout: EncodeLayout;
  withAudio: boolean;
}

export interface RenderResult {
  blob: Blob;
  timeline: Timeline;
  layout: EncodeLayout;
  audioIncluded: boolean;
  audioNote: string;
  encoderConfig: string | null;
  source: { width: number; height: number; rotation: number; codec: string | null; audioCodec: string | null; seconds: number };
  images: { width: number; height: number }[];
  timings: { readMs: number; videoMs: number; audioMs: number; finaliseMs: number; verifyMs: number; totalMs: number };
  heapPeakBytes: number | null;
  checks: VerifyCheck[];
}

export class LabRenderError extends Error {
  readonly phase: RenderPhase | "setup";
  readonly cancelled: boolean;
  constructor(message: string, phase: RenderPhase | "setup", cancelled = false) {
    super(message);
    this.name = "LabRenderError";
    this.phase = phase;
    this.cancelled = cancelled;
  }
}

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
function makeCanvas(width: number, height: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Canvas2D } {
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D | null;
  if (!ctx) throw new LabRenderError("This browser cannot create a 2D canvas.", "setup");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

function heapUsed(): number | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
  return typeof m?.usedJSHeapSize === "number" ? m.usedJSHeapSize : null;
}

export async function renderLabMontage(
  req: RenderRequest,
  onProgress: (p: RenderProgress) => void,
  signal: AbortSignal,
): Promise<RenderResult> {
  const mb = await loadEngine();
  const t0 = performance.now();
  let heapPeak = heapUsed();
  const sampleHeap = () => { const h = heapUsed(); if (h !== null) heapPeak = Math.max(heapPeak ?? 0, h); };
  const checkAbort = (phase: RenderPhase) => { if (signal.aborted) throw new LabRenderError("Cancelled.", phase, true); };

  onProgress({ phase: "reading", fraction: 0 });
  let videoBytes: ArrayBuffer;
  const bitmaps: ImageBitmap[] = [];
  try {
    videoBytes = await req.video.arrayBuffer();
    for (const f of [req.image1, req.image2]) bitmaps.push(await createImageBitmap(f, { imageOrientation: "from-image" }));
  } catch (err) {
    bitmaps.forEach((b) => b.close());
    const e = err as { name?: string; message?: string };
    throw new LabRenderError(`Could not read the chosen files (${e?.name ?? "Error"}: ${e?.message ?? err}). Choose them again from the phone.`, "reading");
  }
  sampleHeap();
  const readMs = performance.now() - t0;

  const input = new mb.Input({ source: new mb.BufferSource(videoBytes), formats: mb.ALL_FORMATS });
  let output: InstanceType<Mediabunny["Output"]> | null = null;
  let finished = false;
  try {
    checkAbort("reading");
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new LabRenderError("The chosen video has no video track.", "reading");
    if (!(await video.canDecode())) throw new LabRenderError(`This phone cannot decode the video (${video.codec ?? "unknown codec"}).`, "reading");
    const audio = await input.getPrimaryAudioTrack();
    const audioDecodable = !!audio && (await audio.canDecode());
    const first = await video.getFirstTimestamp();
    const end = await video.computeDuration();
    const timeline = planTimeline(first, end);

    const layout = req.layout;
    const { width: encW, height: encH } = encodeSize(layout);
    const target = new mb.BufferTarget();
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
    let encoderConfig: string | null = null;
    const videoSource = new mb.VideoSampleSource({
      codec: "avc",
      bitrate: VIDEO_BITRATE,
      onEncoderConfig: (c) => {
        encoderConfig = `${c.codec} ${c.width}×${c.height} ${c.bitrate ?? "?"} bps, hardware: ${c.hardwareAcceleration ?? "no-preference"}`;
      },
    });
    output.addVideoTrack(videoSource, { frameRate: OUTPUT_FPS, rotation: layout === "portrait" ? 0 : 90 });
    const audioSource = req.withAudio ? new mb.AudioBufferSource({ codec: "aac", bitrate: AUDIO_BITRATE }) : null;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();

    const comp = makeCanvas(OUTPUT_WIDTH, OUTPUT_HEIGHT);
    const enc = layout === "portrait" ? comp : makeCanvas(encW, encH);
    const toEncodeCanvas = () => {
      if (enc === comp) return;
      enc.ctx.setTransform(...ROTATED_TRANSFORM);
      enc.ctx.drawImage(comp.canvas, 0, 0);
      enc.ctx.setTransform(1, 0, 0, 1, 0, 0);
    };
    const clear = () => { comp.ctx.fillStyle = "#000"; comp.ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT); };

    let frameNo = 0;
    const tVideo = performance.now();
    const emit = async (keyFrame: boolean) => {
      const sample = new mb.VideoSample(enc.canvas, { timestamp: frameNo / OUTPUT_FPS, duration: 1 / OUTPUT_FPS });
      try {
        await videoSource.add(sample, keyFrame ? { keyFrame: true } : undefined);
      } finally {
        sample.close();
      }
      frameNo++;
      if (frameNo % 5 === 0 || frameNo === timeline.frames) {
        onProgress({ phase: "video", fraction: frameNo / timeline.frames });
        sampleHeap();
      }
    };

    for (const seg of timeline.segments) {
      checkAbort("video");
      if (seg.kind === "video") {
        const fit = containRect(video.displayWidth, video.displayHeight);
        const sink = new mb.CanvasSink(video, { width: fit.width, height: fit.height, fit: "fill", poolSize: 2 });
        const grid = Array.from({ length: seg.frames }, (_, i) => (seg.sourceStart ?? 0) + i / OUTPUT_FPS);
        clear();
        let i = 0;
        for await (const wrapped of sink.canvasesAtTimestamps(grid)) {
          checkAbort("video");
          if (wrapped) { clear(); comp.ctx.drawImage(wrapped.canvas, fit.x, fit.y, fit.width, fit.height); }
          toEncodeCanvas();
          await emit(i === 0);
          i++;
        }
      } else {
        const bmp = bitmaps[seg.kind === "image1" ? 0 : 1];
        const fit = containRect(bmp.width, bmp.height);
        clear();
        comp.ctx.drawImage(bmp, fit.x, fit.y, fit.width, fit.height);
        toEncodeCanvas();
        for (let i = 0; i < seg.frames; i++) {
          checkAbort("video");
          await emit(i === 0);
        }
      }
    }
    videoSource.close();
    const videoMs = performance.now() - tVideo;

    const tAudio = performance.now();
    let audioNote = "Video-only export (no AAC audio track).";
    if (audioSource) {
      onProgress({ phase: "audio", fraction: 0 });
      const length = Math.round(timeline.seconds * AUDIO_SAMPLE_RATE);
      const ctx = new OfflineAudioContext(AUDIO_CHANNELS, length, AUDIO_SAMPLE_RATE);
      const videoSeg = timeline.segments[0];
      const audioWindow = videoSeg.frames / OUTPUT_FPS;
      if (audio && audioDecodable) {
        const sink = new mb.AudioBufferSink(audio);
        for await (const { buffer, timestamp } of sink.buffers(first, first + audioWindow)) {
          checkAbort("audio");
          let when = timestamp - first;
          let offset = 0;
          if (when < 0) { offset = -when; when = 0; }
          const dur = Math.min(buffer.duration - offset, audioWindow - when);
          if (dur <= 0) continue;
          const node = ctx.createBufferSource();
          node.buffer = buffer;
          node.connect(ctx.destination);
          node.start(when, offset, dur);
        }
        audioNote = `Original ${audio.codec ?? ""} audio kept for the video; silence under the images (AAC).`;
      } else {
        audioNote = audio
          ? `The video's ${audio.codec ?? "unknown"} audio cannot be decoded here — silent AAC track.`
          : "The video has no audio — silent AAC track.";
      }
      const mixed = await ctx.startRendering();
      sampleHeap();
      for (let s0 = 0; s0 < length; s0 += AUDIO_SAMPLE_RATE) {
        checkAbort("audio");
        const n = Math.min(AUDIO_SAMPLE_RATE, length - s0);
        const chunk = new AudioBuffer({ length: n, sampleRate: AUDIO_SAMPLE_RATE, numberOfChannels: AUDIO_CHANNELS });
        for (let c = 0; c < AUDIO_CHANNELS; c++) chunk.copyToChannel(mixed.getChannelData(c).subarray(s0, s0 + n), c);
        await audioSource.add(chunk);
        onProgress({ phase: "audio", fraction: Math.min(1, (s0 + n) / length) });
      }
      audioSource.close();
    }
    const audioMs = performance.now() - tAudio;

    onProgress({ phase: "finalising", fraction: 1 });
    const tFinal = performance.now();
    await output.finalize();
    finished = true;
    const blob = new Blob([target.buffer!], { type: "video/mp4" });
    sampleHeap();
    const finaliseMs = performance.now() - tFinal;

    onProgress({ phase: "verifying", fraction: 1 });
    const tVerify = performance.now();
    const facts = await readOutputFacts(mb, blob, timeline);
    const checks = evaluateOutput(facts, timeline, !!audioSource);
    const verifyMs = performance.now() - tVerify;

    return {
      blob,
      timeline,
      layout,
      audioIncluded: !!audioSource,
      audioNote,
      encoderConfig,
      source: {
        width: video.displayWidth,
        height: video.displayHeight,
        rotation: video.rotation,
        codec: video.codec,
        audioCodec: audio?.codec ?? null,
        seconds: end - first,
      },
      images: bitmaps.map((b) => ({ width: b.width, height: b.height })),
      timings: { readMs, videoMs, audioMs, finaliseMs, verifyMs, totalMs: performance.now() - t0 },
      heapPeakBytes: heapPeak,
      checks,
    };
  } catch (err) {
    if (output && !finished) await output.cancel().catch(() => undefined);
    if (err instanceof LabRenderError) throw err;
    const e = err as { name?: string; message?: string };
    throw new LabRenderError(`${e?.name ?? "Error"}: ${e?.message ?? String(err)}`, "video");
  } finally {
    input.dispose();
    bitmaps.forEach((b) => b.close());
  }
}

async function readOutputFacts(mb: Mediabunny, blob: Blob, timeline: Timeline): Promise<OutputFacts> {
  const input = new mb.Input({ source: new mb.BlobSource(blob), formats: [mb.MP4] });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const facts: OutputFacts = {
      videoCodec: video ? await video.getCodecParameterString() : null,
      displayWidth: video?.displayWidth ?? 0,
      displayHeight: video?.displayHeight ?? 0,
      duration: await input.computeDuration(),
      videoPackets: 0,
      keyframes: 0,
      timestampsIncrease: true,
      audioCodec: audio ? await audio.getCodecParameterString() : null,
      decodedSegments: 0,
    };
    if (!video) return facts;
    const packets = new mb.EncodedPacketSink(video);
    let last = -Infinity;
    for (let p = await packets.getFirstPacket({ metadataOnly: true }); p; p = await packets.getNextPacket(p, { metadataOnly: true })) {
      facts.videoPackets++;
      if (p.type === "key") facts.keyframes++;
      if (p.timestamp <= last) facts.timestampsIncrease = false;
      last = p.timestamp;
    }
    const sink = new mb.CanvasSink(video, { width: 108, height: 192, fit: "contain" });
    for (const seg of timeline.segments) {
      const c = await sink.getCanvas(seg.start + Math.floor(seg.frames / 2) / OUTPUT_FPS);
      if (c) facts.decodedSegments++;
    }
    return facts;
  } finally {
    input.dispose();
  }
}
