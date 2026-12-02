// MM0.5 Samsung feasibility harness — pure planning, layout and verification
// rules (no Mediabunny, no DOM) so they can be unit-tested in jsdom.
//
// Fixed timeline: the video (first VIDEO_MAX_SECONDS) → image 1 → image 2.

export const OUTPUT_WIDTH = 1080;
export const OUTPUT_HEIGHT = 1920;
export const OUTPUT_FPS = 30;
export const VIDEO_BITRATE = 6_000_000;
export const AUDIO_BITRATE = 128_000;
export const AUDIO_SAMPLE_RATE = 48_000;
export const AUDIO_CHANNELS = 2;
export const IMAGE_SECONDS = 4;
export const VIDEO_MAX_SECONDS = 15;
/** Conservative starting limits; to be raised only from Samsung evidence. */
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const DURATION_TOLERANCE_SECONDS = 0.25;

export type SegmentKind = "video" | "image1" | "image2";

export interface PlannedSegment {
  kind: SegmentKind;
  /** Output start (seconds). */
  start: number;
  /** Whole frames at OUTPUT_FPS. */
  frames: number;
  /** Video only: source timestamp of the first frame. */
  sourceStart?: number;
}

export interface Timeline {
  segments: PlannedSegment[];
  frames: number;
  seconds: number;
}

/** Plans whole-frame segments so video timestamps and audio windows line up exactly. */
export function planTimeline(sourceFirstTimestamp: number, sourceEndTimestamp: number): Timeline {
  const available = Math.max(0, sourceEndTimestamp - sourceFirstTimestamp);
  const videoFrames = Math.max(1, Math.floor(Math.min(VIDEO_MAX_SECONDS, available) * OUTPUT_FPS));
  const imageFrames = Math.round(IMAGE_SECONDS * OUTPUT_FPS);
  const segments: PlannedSegment[] = [];
  let frame = 0;
  segments.push({ kind: "video", start: 0, frames: videoFrames, sourceStart: sourceFirstTimestamp });
  frame += videoFrames;
  for (const kind of ["image1", "image2"] as const) {
    segments.push({ kind, start: frame / OUTPUT_FPS, frames: imageFrames });
    frame += imageFrames;
  }
  return { segments, frames: frame, seconds: frame / OUTPUT_FPS };
}

export interface Rect { x: number; y: number; width: number; height: number }

/** Largest rectangle with the source's aspect ratio that fits entirely inside the frame (no cropping). */
export function containRect(srcWidth: number, srcHeight: number, frameWidth = OUTPUT_WIDTH, frameHeight = OUTPUT_HEIGHT): Rect {
  if (!(srcWidth > 0 && srcHeight > 0)) return { x: 0, y: 0, width: frameWidth, height: frameHeight };
  const scale = Math.min(frameWidth / srcWidth, frameHeight / srcHeight);
  const width = Math.round(srcWidth * scale);
  const height = Math.round(srcHeight * scale);
  return { x: Math.round((frameWidth - width) / 2), y: Math.round((frameHeight - height) / 2), width, height };
}

export type EncodeLayout = "portrait" | "rotated-landscape";

/**
 * Canvas transform that draws the portrait composition into a landscape
 * (1920×1080) encode canvas so that a player applying 90° clockwise rotation
 * metadata shows it upright. Maps portrait (x, y) → encoded (y, OUTPUT_WIDTH − x).
 */
export const ROTATED_TRANSFORM = [0, -1, 1, 0, 0, OUTPUT_WIDTH] as const;

export function encodeSize(layout: EncodeLayout): { width: number; height: number } {
  return layout === "portrait"
    ? { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT }
    : { width: OUTPUT_HEIGHT, height: OUTPUT_WIDTH };
}

export type InputProblem = { field: "video" | "image1" | "image2"; message: string };

export function checkInputs(files: { video: File | null; image1: File | null; image2: File | null }): InputProblem[] {
  const problems: InputProblem[] = [];
  if (!files.video) problems.push({ field: "video", message: "Choose a video." });
  else if (files.video.size > VIDEO_MAX_BYTES) problems.push({ field: "video", message: `Video is ${formatBytes(files.video.size)}; the lab limit is ${formatBytes(VIDEO_MAX_BYTES)}.` });
  for (const key of ["image1", "image2"] as const) {
    const f = files[key];
    if (!f) problems.push({ field: key, message: `Choose image ${key === "image1" ? 1 : 2}.` });
    else if (f.size > IMAGE_MAX_BYTES) problems.push({ field: key, message: `Image is ${formatBytes(f.size)}; the lab limit is ${formatBytes(IMAGE_MAX_BYTES)}.` });
  }
  return problems;
}

export interface OutputFacts {
  videoCodec: string | null;
  displayWidth: number;
  displayHeight: number;
  duration: number;
  videoPackets: number;
  keyframes: number;
  timestampsIncrease: boolean;
  audioCodec: string | null;
  /** Segments whose middle frame decoded. */
  decodedSegments: number;
}

export interface VerifyCheck { name: string; pass: boolean; detail: string }

export function evaluateOutput(facts: OutputFacts, timeline: Timeline, expectAudio: boolean): VerifyCheck[] {
  const checks: VerifyCheck[] = [];
  const add = (name: string, pass: boolean, detail: string) => checks.push({ name, pass, detail });
  add("H.264 video", !!facts.videoCodec && facts.videoCodec.startsWith("avc1"), facts.videoCodec ?? "no video track");
  add("1080×1920 portrait", facts.displayWidth === OUTPUT_WIDTH && facts.displayHeight === OUTPUT_HEIGHT, `${facts.displayWidth}×${facts.displayHeight}`);
  add("Every frame encoded", facts.videoPackets === timeline.frames, `${facts.videoPackets} of ${timeline.frames}`);
  add("Timestamps only increase", facts.timestampsIncrease, facts.timestampsIncrease ? "yes" : "no");
  add("Keyframe at each item", facts.keyframes >= timeline.segments.length, `${facts.keyframes} keyframes`);
  add("Expected length", Math.abs(facts.duration - timeline.seconds) <= DURATION_TOLERANCE_SECONDS, `${facts.duration.toFixed(2)} s of ${timeline.seconds.toFixed(2)} s`);
  add("Every item decodes", facts.decodedSegments === timeline.segments.length, `${facts.decodedSegments} of ${timeline.segments.length}`);
  if (expectAudio) add("AAC audio", !!facts.audioCodec && facts.audioCodec.startsWith("mp4a.40"), facts.audioCodec ?? "no audio track");
  else add("Video-only (no AAC encoder)", facts.audioCodec === null, facts.audioCodec ?? "no audio track, as labelled");
  return checks;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}
