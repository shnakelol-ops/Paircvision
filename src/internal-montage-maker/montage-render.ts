// Montage Maker renderer — any mix of videos, images and title cards → one
// H.264 MP4 (AAC audio when the browser has a native encoder) with Mediabunny
// 1.40.0 / WebCodecs. Grew out of the MM0.5 harness accepted on the owner's
// Samsung. Nothing is uploaded: videos are read from the picked phone files in
// pieces (short slice reads, see galleryVideoSource), the finished MP4 streams into OPFS when available.
//
// Order of work: the audio mix (original sound per video + background music)
// is rendered first, then frames are drawn and encoded with the mixed audio
// interleaved second by second, so neither track has to be buffered whole.

import { createFileSource, newReadStats, type ReadStats } from "../internal-match-clipper/file-source";
import { loadCoverFonts } from "../internal-matchday-pack/matchday-cover-fonts";
import { drawBackground, drawCaption, drawItem, drawTitleCard, drawWatermark, type Ctx2D } from "./montage-compose";
import {
  AUDIO_BITRATE,
  AUDIO_CHANNELS,
  AUDIO_SAMPLE_RATE,
  FORMATS,
  IMAGE_MAX_BYTES,
  MUSIC_MAX_BYTES,
  OUTPUT_FPS,
  VIDEO_BITRATE,
  containRect,
  encodeSize,
  intensityOf,
  motionOf,
  evaluateOutput,
  formatBytes,
  readMp4HeaderDuration,
  musicGainPoints,
  musicWindow,
  placeItem,
  planTimeline,
  rotatedTransform,
  type CaptionStyle,
  type EncodeLayout,
  type MediaItem,
  type MontageProject,
  type OutputFacts,
  type OutputFormat,
  type PlannedSegment,
  type Timeline,
  type VerifyCheck,
} from "./montage-plan";
import { createChunkScheduler } from "./montage-audio-chunks";
import { NO_MOTION, buildPhotoLayer, drawMovedItem, drawMovedLayer, frameT, motionAt, seedOf, stillStrategy, usesPhotoLayer } from "./montage-motion";
import { createPerfProbe, type PerfProbe, type PerfSummary } from "./montage-perf";
import { cleanMakerFiles, hasOpfs, makerDir, markRunEnded, markRunStarted, removeMakerFile } from "./montage-storage";

type Mediabunny = typeof import("mediabunny");

let engine: Promise<Mediabunny> | null = null;
function loadEngine(): Promise<Mediabunny> {
  engine ??= import("mediabunny").catch((err) => {
    engine = null;
    throw err;
  });
  return engine;
}

/**
 * Source for videos picked from the phone's gallery: short slice reads (Match Clipper's createFileSource), not
 * Mediabunny's BlobSource. BlobSource keeps up to four long-lived blob.slice().stream() readers per Input open until
 * it is disposed; on Android Chrome that is what made the Clipper fail with NotReadableError / "network error" when
 * another reader (the <video> element, another Input) touches the same file. Images, music and the finished MP4 are
 * in-memory or OPFS copies, so they keep BlobSource.
 */
function galleryVideoSource(mb: Mediabunny, file: Blob, stats = newReadStats()) {
  return createFileSource(mb, file, stats);
}

const describe = (err: unknown) => {
  const e = err as { name?: string; message?: string };
  return `${e?.name ?? "Error"}: ${e?.message ?? String(err)}`;
};

// ---------------------------------------------------------------- capabilities

export interface Capabilities {
  webCodecs: boolean;
  offlineAudio: boolean;
  opfs: boolean;
  avc: Record<OutputFormat, boolean>;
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
      codec: "avc1.640028", width: 1080, height: 1920, bitrate: VIDEO_BITRATE, framerate: OUTPUT_FPS, hardwareAcceleration: "prefer-hardware",
    }).then((r) => !!r.supported, () => null);
  }
  const avcAt = (f: OutputFormat) => safe(() => mb.canEncodeVideo("avc", { ...FORMATS[f], bitrate: VIDEO_BITRATE }));
  return {
    webCodecs: typeof g.VideoEncoder === "function" && typeof g.VideoDecoder === "function",
    offlineAudio: typeof g.OfflineAudioContext === "function",
    opfs: hasOpfs(),
    avc: { portrait: await avcAt("portrait"), square: await avcAt("square"), landscape: await avcAt("landscape") },
    avcPortraitHardware,
    aacNative: await safe(() => mb.canEncodeAudio("aac", { numberOfChannels: AUDIO_CHANNELS, sampleRate: AUDIO_SAMPLE_RATE, bitrate: AUDIO_BITRATE })),
    userAgent: navigator.userAgent,
    deviceMemoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    cores: typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
  };
}

// ---------------------------------------------------------------- media probing

export interface ProbedVideo {
  kind: "video";
  width: number;
  height: number;
  rotation: number;
  codec: string | null;
  sourceStart: number;
  sourceEnd: number;
  hasAudio: boolean;
  audioCodec: string | null;
  thumbnail: Blob | null;
}
/** `file` is an in-memory copy of the picked file; use it for the item so later reads never go back to the gallery. */
export interface ProbedImage { kind: "image"; width: number; height: number; thumbnail: Blob | null; file: File }
export interface ProbedMusic { duration: number; codec: string | null; file: File }

export class MediaProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaProbeError";
  }
}

const THUMB = 240;

async function canvasToBlob(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob | null> {
  try {
    if ("convertToBlob" in canvas) return await canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
    return await new Promise<Blob | null>((resolve) => (canvas as HTMLCanvasElement).toBlob(resolve, "image/jpeg", 0.8));
  } catch {
    return null;
  }
}

export async function probeVideo(file: File): Promise<ProbedVideo> {
  const mb = await loadEngine();
  const reads = newReadStats();
  const input = new mb.Input({ source: galleryVideoSource(mb, file, reads), formats: mb.ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => null);
    // A failed read must not look like a file without video.
    if (!video && reads.failure) throw new MediaProbeError(`${file.name}: the phone stopped letting the page read this file (${reads.failure.name}). Pick it again.`);
    if (!video) throw new MediaProbeError(`${file.name}: no video track found.`);
    if (!(await video.canDecode())) throw new MediaProbeError(`${file.name}: this phone cannot decode ${video.codec ?? "this"} video.`);
    const audio = await input.getPrimaryAudioTrack();
    const hasAudio = !!audio && (await audio.canDecode());
    const sourceStart = await video.getFirstTimestamp();
    const sourceEnd = await video.computeDuration();
    let thumbnail: Blob | null = null;
    try {
      const fit = containRect(video.displayWidth, video.displayHeight, THUMB, THUMB);
      const sink = new mb.CanvasSink(video, { width: fit.width, height: fit.height, fit: "fill" });
      const shot = await sink.getCanvas(sourceStart + Math.min(0.5, (sourceEnd - sourceStart) / 2));
      if (shot) thumbnail = await canvasToBlob(shot.canvas);
    } catch {
      /* thumbnail is cosmetic */
    }
    return { kind: "video", width: video.displayWidth, height: video.displayHeight, rotation: video.rotation, codec: video.codec, sourceStart, sourceEnd, hasAudio, audioCodec: audio?.codec ?? null, thumbnail };
  } catch (err) {
    if (err instanceof MediaProbeError) throw err;
    throw new MediaProbeError(`${file.name}: could not read this video (${describe(err)}).`);
  } finally {
    input.dispose();
  }
}

/**
 * Copies a picked file's bytes into memory. A File from the phone's picker is a live reference to the gallery
 * entry: if Android touches that entry after it is picked, Chrome refuses later reads and an image export fails
 * with "The source image could not be decoded". Images and music are small enough to hold; videos stay streamed.
 */
export async function snapshotFile(file: File): Promise<File> {
  return new File([await file.arrayBuffer()], file.name, { type: file.type, lastModified: file.lastModified });
}

export async function probeImage(picked: File): Promise<ProbedImage> {
  // Reject oversized files before any in-memory copy: checkProject stays as the final guard.
  if (picked.size > IMAGE_MAX_BYTES) throw new MediaProbeError(`${picked.name} is ${formatBytes(picked.size)}; the limit for images is ${formatBytes(IMAGE_MAX_BYTES)}.`);
  let bmp: ImageBitmap | null = null;
  let file = picked;
  try {
    file = await snapshotFile(picked);
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = bmp;
    const fit = containRect(width, height, THUMB, THUMB);
    const { canvas, ctx } = makeCanvas(fit.width, fit.height);
    ctx.drawImage(bmp, 0, 0, fit.width, fit.height);
    return { kind: "image", width, height, thumbnail: await canvasToBlob(canvas), file };
  } catch (err) {
    throw new MediaProbeError(`${file.name}: could not read this image (${describe(err)}).`);
  } finally {
    bmp?.close();
  }
}

export async function probeMusic(picked: File): Promise<ProbedMusic> {
  if (picked.size > MUSIC_MAX_BYTES) throw new MediaProbeError(`${picked.name} is ${formatBytes(picked.size)}; the limit for music is ${formatBytes(MUSIC_MAX_BYTES)}.`);
  const file = await snapshotFile(picked).catch((err) => {
    throw new MediaProbeError(`${picked.name}: could not read this music file (${describe(err)}).`);
  });
  const mb = await loadEngine();
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const audio = await input.getPrimaryAudioTrack().catch(() => null);
    if (audio && (await audio.canDecode())) return { duration: (await audio.computeDuration()) - (await audio.getFirstTimestamp()), codec: audio.codec, file };
  } catch {
    /* fall through to the browser's own decoder */
  } finally {
    input.dispose();
  }
  try {
    const decoded = await decodeWhole(file);
    return { duration: decoded.duration, codec: null, file };
  } catch (err) {
    throw new MediaProbeError(`${file.name}: this phone cannot play this music file (${describe(err)}). Try MP3, M4A, AAC or WAV.`);
  }
}

async function decodeWhole(file: File): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(AUDIO_CHANNELS, 1, AUDIO_SAMPLE_RATE);
  return ctx.decodeAudioData(await file.arrayBuffer());
}

// ---------------------------------------------------------------- canvas helpers

function makeCanvas(width: number, height: number, alpha = false): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx2D } {
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d", { alpha }) as Ctx2D | null;
  if (!ctx) throw new MontageRenderError("This browser cannot create a 2D canvas.", "setup");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

/** Caption + watermark drawn once per item onto a transparent layer, then stamped on every frame. */
function overlayFor(caption: string, branding: boolean, style: CaptionStyle, W: number, H: number) {
  if (!caption.trim() && !branding) return null;
  const o = makeCanvas(W, H, true);
  o.ctx.clearRect(0, 0, W, H);
  if (branding) drawWatermark(o.ctx, W, H);
  drawCaption(o.ctx, caption, W, H, style);
  return o.canvas;
}

/**
 * The project background drawn once at frame size. A background photo is decoded exactly once here and released
 * straight away; callers stamp the returned canvas per frame instead of redrawing or re-decoding.
 */
export async function renderBackgroundLayer(project: MontageProject, W: number, H: number): Promise<{ canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx2D }> {
  const layer = makeCanvas(W, H);
  let bgBitmap: ImageBitmap | null = null;
  try {
    if (project.background === "image" && project.backgroundImage) {
      bgBitmap = await createImageBitmap(project.backgroundImage.file, { imageOrientation: "from-image" }).catch((err) => {
        throw new MontageRenderError(`The background photo could not be read (${describe(err)}). Choose it again.`, "preparing");
      });
    }
    drawBackground(layer.ctx, W, H, project.background, bgBitmap);
  } finally {
    bgBitmap?.close();
  }
  return layer;
}

/** Draws one still (image or title) frame — shared by the renderer and the on-screen frame preview. */
function drawStill(ctx: Ctx2D, W: number, H: number, project: MontageProject, seg: PlannedSegment, bitmap: ImageBitmap | null, paint: (ctx: Ctx2D) => void): void {
  if (seg.kind === "title") {
    const card = seg.which === "opening" ? project.opening : project.closing;
    drawTitleCard(ctx, card.text, card.subtitle, W, H, project.background, card.colour, card.style, card.underline, paint);
    return;
  }
  const item = project.items.find((i) => i.id === seg.itemId);
  paint(ctx);
  if (bitmap && item) drawItem(ctx, bitmap, bitmap.width, bitmap.height, item, W, H);
  if (item) {
    if (project.branding) drawWatermark(ctx, W, H);
    drawCaption(ctx, item.caption, W, H, project.captionStyle);
  }
}

/** Decode size for a video item: its display size scaled to what the framing draws, never above the native size. */
function videoSinkSize(item: MediaItem, W: number, H: number): { width: number; height: number } {
  const { src, dest } = placeItem(item, W, H);
  const k = Math.min(1, dest.width / src.width);
  return { width: Math.max(2, Math.round(item.width * k)), height: Math.max(2, Math.round(item.height * k)) };
}

/** A small JPEG of the frame shown during `seg` (middle of a video), for checking crop, captions and titles before rendering. */
export async function previewFrame(project: MontageProject, segIndex: number, width = 360): Promise<Blob | null> {
  const timeline = planTimeline(project);
  const seg = timeline.segments[segIndex];
  if (!seg) return null;
  const f = FORMATS[project.format];
  const W = width, H = Math.round((width * f.height) / f.width);
  await loadCoverFonts();
  const { canvas, ctx } = makeCanvas(W, H);
  let bitmap: ImageBitmap | null = null;
  let bgBitmap: ImageBitmap | null = null;
  try {
    if (project.background === "image" && project.backgroundImage) bgBitmap = await createImageBitmap(project.backgroundImage.file, { imageOrientation: "from-image" }).catch(() => null);
    const item = seg.kind === "title" ? null : project.items.find((i) => i.id === seg.itemId) ?? null;
    if (item?.kind === "image") bitmap = await createImageBitmap(item.file, { imageOrientation: "from-image" });
    if (item?.kind === "video") {
      const mb = await loadEngine();
      const input = new mb.Input({ source: galleryVideoSource(mb, item.file), formats: mb.ALL_FORMATS });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (track) {
          const size = videoSinkSize(item, W, H);
          const shot = await new mb.CanvasSink(track, { ...size, fit: "fill" }).getCanvas(item.trimStart + (item.trimEnd - item.trimStart) / 2);
          if (shot) bitmap = await createImageBitmap(shot.canvas);
        }
      } finally {
        input.dispose();
      }
    }
    drawStill(ctx, W, H, project, seg, bitmap, (c) => drawBackground(c, W, H, project.background, bgBitmap));
    return await canvasToBlob(canvas);
  } finally {
    bitmap?.close();
    bgBitmap?.close();
  }
}

// ---------------------------------------------------------------- rendering

export type RenderPhase = "preparing" | "audio" | "video" | "finalising" | "verifying";
export interface RenderProgress { phase: RenderPhase; fraction: number; frame?: number; frames?: number }

export interface RenderRequest {
  project: MontageProject;
  layout: EncodeLayout;
  /** Include an AAC track (native encoder available). */
  withAudio: boolean;
  /** Stream into OPFS (default: when available). */
  useOpfs?: boolean;
}

export interface RenderResult {
  blob: Blob;
  timeline: Timeline;
  format: OutputFormat;
  layout: EncodeLayout;
  audioIncluded: boolean;
  audioNotes: string[];
  encoderConfig: string | null;
  storage: "opfs" | "memory";
  timings: { audioMs: number; videoMs: number; finaliseMs: number; verifyMs: number; totalMs: number };
  heapPeakBytes: number | null;
  checks: VerifyCheck[];
  /** Where the time went (accumulated per phase). */
  perf?: PerfSummary;
  /** Sound settings exactly as used for this render (the project may have been edited since). */
  renderedAudio?: { videoVolume: number; musicVolume: number; musicName: string | null; fadeIn: boolean; fadeOut: boolean };
}

export class MontageRenderError extends Error {
  readonly phase: RenderPhase | "setup";
  readonly cancelled: boolean;
  /** The item whose file failed, so the screen can offer to replace just that file. */
  readonly itemId: string | null;
  constructor(message: string, phase: RenderPhase | "setup", cancelled = false, itemId: string | null = null) {
    super(message);
    this.name = "MontageRenderError";
    this.phase = phase;
    this.cancelled = cancelled;
    this.itemId = itemId;
  }
}

/** True for the phone refusing to read a picked file (Android revoked the gallery reference). */
export function isSourceReadFailure(err: unknown, reads?: ReadStats): boolean {
  if (reads?.failure) return true;
  const e = err as { name?: string; message?: string } | null;
  return e?.name === "SourceReadError" || e?.name === "NotReadableError" || /NotReadableError|SourceReadError/.test(e?.message ?? "");
}

export function sourceReadMessage(fileName: string, reads?: ReadStats): string {
  const f = reads?.failure;
  const where = f ? ` (${f.name} at ${formatBytes(f.start)}–${formatBytes(f.end)})` : "";
  return `${fileName}: the phone stopped letting this page read the file${where}. Your project is kept. Replace just this file below, then tap Create MP4 again.`;
}

function heapUsed(): number | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
  return typeof m?.usedJSHeapSize === "number" ? m.usedJSHeapSize : null;
}

const OUTPUT_PREFIX = "montage-";
const tick = () => performance.now();

export async function renderMontage(req: RenderRequest, onProgress: (p: RenderProgress) => void, signal: AbortSignal): Promise<RenderResult> {
  const mb = await loadEngine();
  const t0 = performance.now();
  const perf = createPerfProbe();
  const { project, layout } = req;
  const timeline = planTimeline(project);
  const { width: W, height: H } = FORMATS[project.format];
  const { width: encW, height: encH } = encodeSize(project.format, layout);
  let heapPeak = heapUsed();
  const sampleHeap = () => { const h = heapUsed(); if (h !== null) heapPeak = Math.max(heapPeak ?? 0, h); };
  const checkAbort = (phase: RenderPhase) => { if (signal.aborted) throw new MontageRenderError("Cancelled.", phase, true); };
  let phase: RenderPhase = "preparing";
  onProgress({ phase, fraction: 0 });

  const useOpfs = (req.useOpfs ?? true) && hasOpfs();
  const storedName = `${OUTPUT_PREFIX}${Date.now()}.mp4`;
  let writable: FileSystemWritableFileStream | null = null;
  let handle: FileSystemFileHandle | null = null;
  let output: InstanceType<Mediabunny["Output"]> | null = null;
  let finished = false;
  markRunStarted();
  try {
    await loadCoverFonts();
    if (useOpfs) await cleanMakerFiles();
    checkAbort(phase);

    // 1. Audio mix.
    phase = "audio";
    const tAudio = performance.now();
    const audioNotes: string[] = [];
    let mixed: AudioBuffer | null = null;
    if (req.withAudio) {
      mixed = await mixAudio(mb, project, timeline, audioNotes, (f) => onProgress({ phase: "audio", fraction: f }), () => checkAbort("audio"), perf);
      sampleHeap();
    } else audioNotes.push("Video-only export: this browser has no built-in AAC encoder.");
    const audioMs = performance.now() - tAudio;

    // 2. Output.
    phase = "video";
    let target: InstanceType<Mediabunny["Target"]>;
    if (useOpfs) {
      handle = await (await makerDir()).getFileHandle(storedName, { create: true });
      writable = await handle.createWritable();
      target = new mb.StreamTarget(writable as unknown as WritableStream<import("mediabunny").StreamTargetChunk>, { chunked: true, chunkSize: 4 * 1024 * 1024 });
    } else target = new mb.BufferTarget();
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: useOpfs ? "reserve" : "in-memory" }), target });
    let encoderConfig: string | null = null;
    const videoSource = new mb.VideoSampleSource({
      codec: "avc",
      bitrate: VIDEO_BITRATE,
      onEncoderConfig: (c) => {
        encoderConfig = `${c.codec} ${c.width}×${c.height} ${c.bitrate ?? "?"} bps, hardware: ${c.hardwareAcceleration ?? "no-preference"}`;
      },
    });
    output.addVideoTrack(videoSource, { frameRate: OUTPUT_FPS, rotation: layout === "native" ? 0 : 90, maximumPacketCount: timeline.frames + 4 });
    const audioSource = mixed ? new mb.AudioBufferSource({ codec: "aac", bitrate: AUDIO_BITRATE }) : null;
    const audioSamples = Math.round(timeline.seconds * AUDIO_SAMPLE_RATE);
    if (audioSource) output.addAudioTrack(audioSource, { maximumPacketCount: Math.ceil(audioSamples / 1024) + 16 });
    await output.start();

    // Mixed audio is fed one second ahead of the frames being encoded.
    let audioFed = 0;
    const feedAudio = async (untilSeconds: number) => {
      if (!audioSource || !mixed) return;
      const until = Math.min(audioSamples, Math.round(untilSeconds * AUDIO_SAMPLE_RATE));
      while (audioFed < until) {
        const n = Math.min(AUDIO_SAMPLE_RATE, until - audioFed);
        const chunk = new AudioBuffer({ length: n, sampleRate: AUDIO_SAMPLE_RATE, numberOfChannels: AUDIO_CHANNELS });
        for (let c = 0; c < AUDIO_CHANNELS; c++) chunk.copyToChannel(mixed.getChannelData(c).subarray(audioFed, audioFed + n), c);
        const ta = tick();
        await audioSource.add(chunk);
        perf.add("audioFeed", tick() - ta);
        audioFed += n;
      }
    };

    const comp = makeCanvas(W, H);
    // The background is drawn ONCE into its own layer (the picture, if any, is decoded once and released),
    // then stamped with a single drawImage wherever a frame needs it.
    const bgLayer = await renderBackgroundLayer(project, W, H);
    const stampBackground = (c: Ctx2D) => { c.drawImage(bgLayer.canvas, 0, 0); };
    const enc = layout === "native" ? comp : makeCanvas(encW, encH);
    const toEncodeCanvas = () => {
      if (enc === comp) return;
      enc.ctx.setTransform(...rotatedTransform(W));
      enc.ctx.drawImage(comp.canvas, 0, 0);
      enc.ctx.setTransform(1, 0, 0, 1, 0, 0);
    };

    const tVideo = performance.now();
    perf.beginVideo();
    let frameNo = 0;
    const emit = async (keyFrame: boolean, kind: "video" | "still" | "motion") => {
      const te = tick();
      const sample = new mb.VideoSample(enc.canvas, { timestamp: frameNo / OUTPUT_FPS, duration: 1 / OUTPUT_FPS });
      const tAdd = tick();
      perf.add("sampleCreate", tAdd - te);
      try {
        await videoSource.add(sample, keyFrame ? { keyFrame: true } : undefined);
      } finally {
        sample.close();
      }
      const tDone = tick();
      perf.add(kind === "video" ? "encodeAddVideo" : kind === "motion" ? "encodeAddMotion" : "encodeAddStill", tDone - tAdd);
      frameNo++;
      perf.frame(kind, tDone - te, frameNo);
      if (frameNo % OUTPUT_FPS === 0) await feedAudio(frameNo / OUTPUT_FPS + 1);
      if (frameNo % 5 === 0 || frameNo === timeline.frames) {
        onProgress({ phase: "video", fraction: frameNo / timeline.frames, frame: frameNo, frames: timeline.frames });
        sampleHeap();
      }
    };

    await feedAudio(1);
    for (const seg of timeline.segments) {
      checkAbort("video");
      const item: MediaItem | null = seg.kind === "title" ? null : project.items.find((i) => i.id === seg.itemId) ?? null;
      if (seg.kind === "video" && item?.kind === "video") {
        const reads = newReadStats();
        const input = new mb.Input({ source: galleryVideoSource(mb, item.file, reads), formats: mb.ALL_FORMATS });
        try {
          const track = await input.getPrimaryVideoTrack();
          if (!track) throw new MontageRenderError(isSourceReadFailure(null, reads) ? sourceReadMessage(item.file.name, reads) : `${item.file.name}: no video track.`, "video", false, item.id);
          const size = videoSinkSize(item, W, H);
          const sink = new mb.CanvasSink(track, { ...size, fit: "fill", poolSize: 2 });
          const overlay = overlayFor(item.caption, project.branding, project.captionStyle, W, H);
          const grid = Array.from({ length: seg.frames }, (_, i) => seg.sourceStart + i / OUTPUT_FPS);
          stampBackground(comp.ctx);
          let i = 0;
          const iterator = sink.canvasesAtTimestamps(grid)[Symbol.asyncIterator]();
          for (;;) {
            const tw = tick();
            const next = await iterator.next();
            perf.add("videoDecodeWait", tick() - tw);
            if (next.done) break;
            const wrapped = next.value;
            checkAbort("video");
            const td = tick();
            if (wrapped) {
              stampBackground(comp.ctx);
              drawItem(comp.ctx, wrapped.canvas, size.width, size.height, item, W, H);
              if (overlay) comp.ctx.drawImage(overlay, 0, 0);
            }
            toEncodeCanvas();
            perf.add("draw", tick() - td);
            await emit(i === 0, "video");
            i++;
          }
          while (i < seg.frames) { toEncodeCanvas(); await emit(i === 0, "video"); i++; }
        } catch (err) {
          if (err instanceof MontageRenderError) throw err;
          if (signal.aborted) throw err;
          if (isSourceReadFailure(err, reads)) throw new MontageRenderError(sourceReadMessage(item.file.name, reads), "video", false, item.id);
          throw new MontageRenderError(`${item.file.name}: ${describe(err)}. If the file was moved or deleted, replace it below.`, "video", false, item.id);
        } finally {
          input.dispose();
        }
      } else {
        let bitmap: ImageBitmap | null = null;
        const moving = stillStrategy(item, item ? motionOf(item) : "none") === "motion";
        try {
          if (item?.kind === "image") {
            bitmap = await createImageBitmap(item.file, { imageOrientation: "from-image" }).catch((err) => {
              throw new MontageRenderError(`${item.file.name}: ${describe(err)}. If the file was moved or deleted, replace it below.`, "video", false, item.id);
            });
          }
          if (moving && item?.kind === "image" && bitmap) {
            // Moving photograph: the decoded photo is kept for the segment and re-placed each frame by the shared
            // motion engine. Background and caption layers are still the cached ones.
            const overlay = overlayFor(item.caption, project.branding, project.captionStyle, W, H);
            const motion = motionOf(item);
            const seed = seedOf(item.id);
            const opts = { seconds: seg.frames / OUTPUT_FPS, intensity: intensityOf(item) };
            const pose = { ...NO_MOTION }; // one object reused for every frame of the segment
            // Rotating effects resample the photograph once into a framed layer (about half the per-frame cost of
            // rotating the full-resolution bitmap), after which the decoded bitmap is no longer needed.
            const layer = usesPhotoLayer(motion) ? buildPhotoLayer((w, h) => makeCanvas(w, h, true), bitmap, bitmap.width, bitmap.height, item, W, H) : null;
            if (layer) { bitmap.close(); bitmap = null; }
            for (let i = 0; i < seg.frames; i++) {
              checkAbort("video");
              const td = tick();
              stampBackground(comp.ctx);
              const state = motionAt(motion, frameT(i, seg.frames), seed, opts, pose);
              if (layer) drawMovedLayer(comp.ctx, layer, W, H, state);
              else drawMovedItem(comp.ctx, bitmap!, bitmap!.width, bitmap!.height, item, W, H, state);
              if (overlay) comp.ctx.drawImage(overlay, 0, 0);
              toEncodeCanvas();
              perf.add("draw", tick() - td);
              await emit(i === 0, "motion");
            }
          } else {
            const td = tick();
            drawStill(comp.ctx, W, H, project, seg, bitmap, stampBackground);
            toEncodeCanvas();
            perf.add("draw", tick() - td);
          }
        } finally {
          bitmap?.close();
        }
        if (!moving) {
          for (let i = 0; i < seg.frames; i++) {
            checkAbort("video");
            await emit(i === 0, "still");
          }
        }
      }
    }
    videoSource.close();
    await feedAudio(timeline.seconds + 1);
    audioSource?.close();
    mixed = null;
    const videoMs = performance.now() - tVideo;

    phase = "finalising";
    onProgress({ phase, fraction: 1 });
    const tFinal = performance.now();
    await output.finalize();
    finished = true;
    // Cancel is not offered from here on; if an abort still arrives, discard the finished file rather than report success.
    const discardIfCancelled = async (at: RenderPhase) => {
      if (!signal.aborted) return;
      writable = null;
      await removeMakerFile(storedName);
      throw new MontageRenderError("Cancelled.", at, true);
    };
    await discardIfCancelled("finalising");
    let blob: Blob;
    if (handle) {
      writable = null;
      blob = await handle.getFile();
    } else blob = new Blob([(target as InstanceType<Mediabunny["BufferTarget"]>).buffer!], { type: "video/mp4" });
    sampleHeap();
    const finaliseMs = performance.now() - tFinal;

    phase = "verifying";
    onProgress({ phase, fraction: 1 });
    const tVerify = performance.now();
    const facts = await readOutputFacts(mb, blob, timeline);
    const checks = evaluateOutput(facts, timeline, project.format, !!audioSource);
    const verifyMs = performance.now() - tVerify;
    await discardIfCancelled("verifying");

    return {
      blob,
      timeline,
      format: project.format,
      layout,
      audioIncluded: !!audioSource,
      audioNotes,
      encoderConfig,
      storage: handle ? "opfs" : "memory",
      timings: { audioMs, videoMs, finaliseMs, verifyMs, totalMs: performance.now() - t0 },
      heapPeakBytes: heapPeak,
      checks,
      perf: perf.summary(),
      renderedAudio: {
        videoVolume: project.audio.videoVolume,
        musicVolume: project.audio.musicVolume,
        musicName: project.audio.music?.file.name ?? null,
        fadeIn: project.audio.fadeIn,
        fadeOut: project.audio.fadeOut,
      },
    };
  } catch (err) {
    if (output && !finished) await output.cancel().catch(() => undefined);
    if (writable) await writable.abort().catch(() => undefined);
    if (handle && !finished) await removeMakerFile(storedName);
    if (err instanceof MontageRenderError) throw err;
    if (signal.aborted) throw new MontageRenderError("Cancelled.", phase, true);
    throw new MontageRenderError(describe(err), phase);
  } finally {
    perf.dispose();
    markRunEnded();
  }
}

/** Renders the whole soundtrack: each kept video's own sound at its place in the timeline, plus continuous music. */
export async function mixAudio(mb: Mediabunny, project: MontageProject, timeline: Timeline, notes: string[], onFraction: (f: number) => void, checkAbort: () => void, perf: PerfProbe = createPerfProbe()): Promise<AudioBuffer> {
  const length = Math.max(1, Math.round(timeline.seconds * AUDIO_SAMPLE_RATE));
  const ctx = new OfflineAudioContext(AUDIO_CHANNELS, length, AUDIO_SAMPLE_RATE);
  const { audio } = project;
  const videoBus = ctx.createGain();
  videoBus.gain.value = audio.videoVolume;
  const musicBus = ctx.createGain();
  // A fast limiter on the sum keeps commentary + music from clipping when both are loud.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  videoBus.connect(limiter);
  musicBus.connect(limiter);
  limiter.connect(ctx.destination);

  const videoSegs = timeline.segments.filter((s): s is Extract<PlannedSegment, { kind: "video" }> => s.kind === "video");
  const steps = videoSegs.length + (audio.music ? 1 : 0) + 1;
  let step = 0;
  let keptCount = 0;
  for (const seg of videoSegs) {
    checkAbort();
    const item = project.items.find((i) => i.id === seg.itemId);
    if (item?.kind !== "video") continue;
    if (!item.keepAudio || audio.videoVolume <= 0) { onFraction(++step / steps); continue; }
    if (!item.hasAudio) { notes.push(`${item.file.name}: no sound to keep.`); onFraction(++step / steps); continue; }
    const reads = newReadStats();
    const input = new mb.Input({ source: galleryVideoSource(mb, item.file, reads), formats: mb.ALL_FORMATS });
    const pieces = createChunkScheduler(ctx, videoBus);
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) { notes.push(`${item.file.name}: sound cannot be decoded here.`); continue; }
      const span = seg.frames / OUTPUT_FPS;
      const it = new mb.AudioBufferSink(track).buffers(seg.sourceStart, seg.sourceStart + span)[Symbol.asyncIterator]();
      for (;;) {
        const tw = tick();
        const next = await it.next();
        perf.add("audioDecode", tick() - tw);
        if (next.done || !next.value) break;
        const { buffer, timestamp } = next.value;
        checkAbort();
        perf.audioNode(buffer.sampleRate);
        let rel = timestamp - seg.sourceStart;
        let offset = 0;
        if (rel < 0) { offset = -rel; rel = 0; }
        const dur = Math.min(buffer.duration - offset, span - rel);
        if (dur <= 0) continue;
        pieces.add(buffer, seg.start + rel, offset, dur);
      }
      pieces.flush();
      keptCount++;
    } catch (err) {
      if (err instanceof MontageRenderError) throw err;
      if (isSourceReadFailure(err, reads)) throw new MontageRenderError(sourceReadMessage(item.file.name, reads), "audio", false, item.id);
      throw err;
    } finally {
      input.dispose();
      onFraction(++step / steps);
    }
  }
  if (keptCount) notes.push(`Original sound kept for ${keptCount} video${keptCount === 1 ? "" : "s"} at ${Math.round(audio.videoVolume * 100)}%.`);

  if (audio.music) {
    checkAbort();
    const tm = tick();
    const placed = await scheduleMusic(mb, ctx, musicBus, project, timeline.seconds, checkAbort);
    perf.add("audioDecode", tick() - tm);
    notes.push(placed);
    onFraction(++step / steps);
  }
  if (!keptCount && !audio.music) notes.push("No sound chosen: silent AAC track.");

  const tr = tick();
  const rendered = await ctx.startRendering();
  perf.add("audioRender", tick() - tr);
  onFraction(1);
  return rendered;
}

/** Schedules the music: from the chosen start, looping from the track's beginning if asked, trimmed to the montage. */
async function scheduleMusic(mb: Mediabunny, ctx: OfflineAudioContext, bus: GainNode, project: MontageProject, montageSeconds: number, checkAbort: () => void): Promise<string> {
  const music = project.audio.music!;
  const win = musicWindow(music, montageSeconds);
  const pts = musicGainPoints(project.audio.musicVolume, win.playSeconds, project.audio.fadeIn, project.audio.fadeOut);
  bus.gain.setValueAtTime(pts[0]?.[1] ?? 0, 0);
  for (const [t, g] of pts.slice(1)) bus.gain.linearRampToValueAtTime(g, t);

  // Passes: [outputStart, trackFrom, seconds].
  const passes: [number, number, number][] = [];
  const start = music.duration - win.remaining;
  let at = 0;
  passes.push([0, start, Math.min(win.remaining, win.playSeconds)]);
  at += passes[0][2];
  while (music.loop && at < win.playSeconds - 1e-3 && music.duration > 0.25) {
    const len = Math.min(music.duration, win.playSeconds - at);
    passes.push([at, 0, len]);
    at += len;
  }

  const input = new mb.Input({ source: new mb.BlobSource(music.file), formats: mb.ALL_FORMATS });
  const pieces = createChunkScheduler(ctx, bus);
  let streamed = false;
  try {
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (track && (await track.canDecode())) {
      const first = await track.getFirstTimestamp();
      const sink = new mb.AudioBufferSink(track);
      for (const [outAt, from, len] of passes) {
        for await (const { buffer, timestamp } of sink.buffers(first + from, first + from + len)) {
          checkAbort();
          let rel = timestamp - first - from;
          let offset = 0;
          if (rel < 0) { offset = -rel; rel = 0; }
          const dur = Math.min(buffer.duration - offset, len - rel);
          if (dur <= 0) continue;
          pieces.add(buffer, outAt + rel, offset, dur);
        }
        pieces.flush();
      }
      streamed = true;
    }
  } finally {
    input.dispose();
  }
  if (!streamed) {
    const whole = await decodeWhole(music.file);
    for (const [outAt, from, len] of passes) {
      const node = ctx.createBufferSource();
      node.buffer = whole;
      node.connect(bus);
      node.start(outAt, from, len);
    }
  }
  const loops = passes.length > 1 ? `, looped ${passes.length - 1}×` : "";
  const short = !music.loop && win.playSeconds < montageSeconds - 0.05 ? ` (music ends at ${win.playSeconds.toFixed(1)} s)` : "";
  return `Music ${music.file.name} from ${start.toFixed(1)} s at ${Math.round(project.audio.musicVolume * 100)}%${loops}${short}.`;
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
      audioDuration: audio ? await audio.computeDuration() : null,
      decodedSegments: 0,
      headerDuration: await readMp4HeaderDuration(async (o, n) => new Uint8Array(await blob.slice(o, o + n).arrayBuffer()), blob.size),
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
    const sink = new mb.CanvasSink(video, { width: 96, height: 96, fit: "contain" });
    for (const seg of timeline.segments) {
      const c = await sink.getCanvas((seg.start * OUTPUT_FPS + Math.floor(seg.frames / 2)) / OUTPUT_FPS);
      if (c) facts.decodedSegments++;
    }
    return facts;
  } finally {
    input.dispose();
  }
}

/** Removes finished exports left in OPFS (call when the screen opens and after the user is done). */
export const cleanupExports = (keep: string | null = null) => cleanMakerFiles(keep);
