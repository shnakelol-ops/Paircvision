// Montage Maker — pure project model, timeline planning, geometry, limits and
// output verification (no Mediabunny, no DOM), so it is unit-tested in jsdom.
// The renderer (montage-render.ts) grew out of the MM0.5 Samsung harness.

export type OutputFormat = "portrait" | "square" | "landscape";

export const FORMATS: Record<OutputFormat, { width: number; height: number; label: string }> = {
  portrait: { width: 1080, height: 1920, label: "Portrait 9:16" },
  square: { width: 1080, height: 1080, label: "Square 1:1" },
  landscape: { width: 1920, height: 1080, label: "Landscape 16:9" },
};
export const DEFAULT_FORMAT: OutputFormat = "portrait";

export const OUTPUT_FPS = 30;
export const VIDEO_BITRATE = 6_000_000;
export const AUDIO_BITRATE = 128_000;
export const AUDIO_SAMPLE_RATE = 48_000;
export const AUDIO_CHANNELS = 2;
export const DURATION_TOLERANCE_SECONDS = 0.25;

export const MAX_MONTAGE_SECONDS = 60;
export const MAX_ITEMS = 20;
export const MIN_VIDEO_SECONDS = 0.5;
/** Videos are read from the phone in pieces (never copied whole), so this guards the gallery picker, not memory. */
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 25 * 1024 * 1024;
/** Music is decoded whole into memory, so it keeps a tighter limit. */
export const MUSIC_MAX_BYTES = 40 * 1024 * 1024;

export const IMAGE_SECONDS_CHOICES = [2, 3, 4, 5, 6, 8, 10] as const;
export const DEFAULT_IMAGE_SECONDS = 4;
export const TITLE_SECONDS_CHOICES = [2, 3, 4, 5] as const;
export const DEFAULT_TITLE_SECONDS = 3;
export const FADE_SECONDS = 1.5;
export const MAX_CROP = 0.45;
export const CAPTION_MAX_LENGTH = 90;

/** Fractions of the source removed from each edge (0 = none). */
export interface Crop { top: number; bottom: number; left: number; right: number }
export const NO_CROP: Crop = { top: 0, bottom: 0, left: 0, right: 0 };

interface BaseItem { id: string; file: File; caption: string; width: number; height: number }

export interface VideoItem extends BaseItem {
  kind: "video";
  /** Source timestamps (seconds) of the first frame and the end of the video. */
  sourceStart: number;
  sourceEnd: number;
  trimStart: number;
  trimEnd: number;
  hasAudio: boolean;
  keepAudio: boolean;
  rotation: number;
  codec: string | null;
}

export interface ImageItem extends BaseItem {
  kind: "image";
  seconds: number;
  crop: Crop;
}

export type MediaItem = VideoItem | ImageItem;

export interface TitleCard { enabled: boolean; text: string; subtitle: string; seconds: number }

export interface MusicTrack {
  file: File;
  duration: number;
  /** Where in the track the montage starts (seconds). */
  start: number;
  loop: boolean;
}

export interface AudioSettings {
  music: MusicTrack | null;
  /** 0–1 */
  musicVolume: number;
  /** 0–1, applies to every video's own sound that is kept. */
  videoVolume: number;
  fadeIn: boolean;
  fadeOut: boolean;
}

export type Background = "brand" | "black";

export interface MontageProject {
  items: MediaItem[];
  opening: TitleCard;
  closing: TitleCard;
  format: OutputFormat;
  background: Background;
  branding: boolean;
  audio: AudioSettings;
}

export function emptyProject(): MontageProject {
  return {
    items: [],
    opening: { enabled: false, text: "", subtitle: "", seconds: DEFAULT_TITLE_SECONDS },
    closing: { enabled: false, text: "PáircVision", subtitle: "", seconds: DEFAULT_TITLE_SECONDS },
    format: DEFAULT_FORMAT,
    background: "brand",
    branding: true,
    audio: { music: null, musicVolume: 0.6, videoVolume: 1, fadeIn: true, fadeOut: true },
  };
}

export type PlannedSegment =
  | { kind: "title"; which: "opening" | "closing"; start: number; frames: number }
  | { kind: "video"; itemId: string; start: number; frames: number; sourceStart: number }
  | { kind: "image"; itemId: string; start: number; frames: number };

export interface Timeline { segments: PlannedSegment[]; frames: number; seconds: number }

export function itemSeconds(item: MediaItem): number {
  return item.kind === "video" ? Math.max(0, item.trimEnd - item.trimStart) : item.seconds;
}

const toFrames = (seconds: number) => Math.max(1, Math.round(seconds * OUTPUT_FPS));

/** Whole-frame segments in output order, so video timestamps and the audio mix line up exactly. */
export function planTimeline(p: Pick<MontageProject, "items" | "opening" | "closing">): Timeline {
  const segments: PlannedSegment[] = [];
  let frame = 0;
  const push = (s: PlannedSegment) => { segments.push(s); frame += s.frames; };
  if (p.opening.enabled) push({ kind: "title", which: "opening", start: frame / OUTPUT_FPS, frames: toFrames(p.opening.seconds) });
  for (const item of p.items) {
    const start = frame / OUTPUT_FPS;
    if (item.kind === "video") push({ kind: "video", itemId: item.id, start, frames: toFrames(itemSeconds(item)), sourceStart: item.trimStart });
    else push({ kind: "image", itemId: item.id, start, frames: toFrames(item.seconds) });
  }
  if (p.closing.enabled) push({ kind: "title", which: "closing", start: frame / OUTPUT_FPS, frames: toFrames(p.closing.seconds) });
  return { segments, frames: frame, seconds: frame / OUTPUT_FPS };
}

export interface Rect { x: number; y: number; width: number; height: number }

/** Largest rectangle with the source's aspect ratio that fits entirely inside the frame (no cropping). */
export function containRect(srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number): Rect {
  if (!(srcWidth > 0 && srcHeight > 0)) return { x: 0, y: 0, width: frameWidth, height: frameHeight };
  const scale = Math.min(frameWidth / srcWidth, frameHeight / srcHeight);
  const width = Math.round(srcWidth * scale);
  const height = Math.round(srcHeight * scale);
  return { x: Math.round((frameWidth - width) / 2), y: Math.round((frameHeight - height) / 2), width, height };
}

export function clampCrop(c: Crop): Crop {
  const k = (v: number) => Math.min(MAX_CROP, Math.max(0, Number.isFinite(v) ? v : 0));
  return { top: k(c.top), bottom: k(c.bottom), left: k(c.left), right: k(c.right) };
}

export function hasCrop(c: Crop): boolean {
  return c.top > 0 || c.bottom > 0 || c.left > 0 || c.right > 0;
}

/** The part of the source that remains after the crop, in source pixels. */
export function cropSourceRect(srcWidth: number, srcHeight: number, crop: Crop): Rect {
  const c = clampCrop(crop);
  const x = Math.round(srcWidth * c.left);
  const y = Math.round(srcHeight * c.top);
  return { x, y, width: Math.max(1, Math.round(srcWidth * (1 - c.left - c.right))), height: Math.max(1, Math.round(srcHeight * (1 - c.top - c.bottom))) };
}

/** "native" encodes the frame as-is; "rotated" encodes portrait as landscape frames with 90° rotation metadata (encoder fallback). */
export type EncodeLayout = "native" | "rotated";

export function encodeSize(format: OutputFormat, layout: EncodeLayout): { width: number; height: number } {
  const f = FORMATS[format];
  return layout === "native" ? { width: f.width, height: f.height } : { width: f.height, height: f.width };
}

/** Draws a frame of width `frameWidth` into a rotated encode canvas: maps (x, y) → (y, frameWidth − x). */
export function rotatedTransform(frameWidth: number): [number, number, number, number, number, number] {
  return [0, -1, 1, 0, 0, frameWidth];
}

export interface MusicWindow {
  /** Output seconds during which music plays. */
  playSeconds: number;
  /** Seconds of the track from `start` to its end. */
  remaining: number;
}

export function musicWindow(music: MusicTrack, montageSeconds: number): MusicWindow {
  const start = Math.min(Math.max(0, music.start), Math.max(0, music.duration - 0.1));
  const remaining = Math.max(0, music.duration - start);
  return { remaining, playSeconds: music.loop ? montageSeconds : Math.min(montageSeconds, remaining) };
}

/** Pieces of the track that play, as [montageAt, trackFrom, seconds]: the chosen start, then (if looping) from the track's beginning. */
export function musicPasses(music: MusicTrack, montageSeconds: number): [number, number, number][] {
  const win = musicWindow(music, montageSeconds);
  if (win.playSeconds <= 0) return [];
  const passes: [number, number, number][] = [[0, music.duration - win.remaining, Math.min(win.remaining, win.playSeconds)]];
  let at = passes[0][2];
  while (music.loop && at < win.playSeconds - 1e-3 && music.duration > 0.25) {
    const len = Math.min(music.duration, win.playSeconds - at);
    passes.push([at, 0, len]);
    at += len;
  }
  return passes;
}

/** Gain automation points (time, gain) for the music: optional fade in at 0 and fade out at the end of what plays. */
export function musicGainPoints(volume: number, playSeconds: number, fadeIn: boolean, fadeOut: boolean): [number, number][] {
  if (playSeconds <= 0) return [];
  const fade = Math.min(FADE_SECONDS, playSeconds / 3);
  const pts: [number, number][] = [[0, fadeIn ? 0 : volume]];
  if (fadeIn) pts.push([fade, volume]);
  if (fadeOut) { pts.push([Math.max(fadeIn ? fade : 0, playSeconds - fade), volume]); pts.push([playSeconds, 0]); }
  else pts.push([playSeconds, volume]);
  return pts;
}

export type ProblemField = "items" | "duration" | "titles" | "music" | string;
export interface Problem { field: ProblemField; message: string }

export function checkProject(p: MontageProject): Problem[] {
  const problems: Problem[] = [];
  if (p.items.length === 0) problems.push({ field: "items", message: "Add at least one video or image." });
  if (p.items.length > MAX_ITEMS) problems.push({ field: "items", message: `Up to ${MAX_ITEMS} items per montage.` });
  for (const it of p.items) {
    const limit = it.kind === "video" ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES;
    if (it.file.size > limit) problems.push({ field: it.id, message: `${it.file.name} is ${formatBytes(it.file.size)}; the limit is ${formatBytes(limit)}.` });
    if (it.kind === "video" && itemSeconds(it) < MIN_VIDEO_SECONDS) problems.push({ field: it.id, message: `${it.file.name}: keep at least ${MIN_VIDEO_SECONDS} s.` });
  }
  if (p.opening.enabled && !p.opening.text.trim()) problems.push({ field: "titles", message: "Type the opening title, or turn it off." });
  if (p.closing.enabled && !p.closing.text.trim()) problems.push({ field: "titles", message: "Type the closing title, or turn it off." });
  const seconds = planTimeline(p).seconds;
  if (seconds > MAX_MONTAGE_SECONDS + 1e-6) problems.push({ field: "duration", message: `The montage is ${formatClock(seconds)}; the limit is ${formatClock(MAX_MONTAGE_SECONDS)}. Trim videos or shorten images.` });
  if (p.audio.music && p.audio.music.file.size > MUSIC_MAX_BYTES) problems.push({ field: "music", message: `Music file is ${formatBytes(p.audio.music.file.size)}; the limit is ${formatBytes(MUSIC_MAX_BYTES)}.` });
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
  audioDuration: number | null;
  /** Segments whose middle frame decoded. */
  decodedSegments: number;
}

export interface VerifyCheck { name: string; pass: boolean; detail: string }

export function evaluateOutput(facts: OutputFacts, timeline: Timeline, format: OutputFormat, expectAudio: boolean): VerifyCheck[] {
  const { width, height } = FORMATS[format];
  const checks: VerifyCheck[] = [];
  const add = (name: string, pass: boolean, detail: string) => checks.push({ name, pass, detail });
  add("H.264 video", !!facts.videoCodec && facts.videoCodec.startsWith("avc1"), facts.videoCodec ?? "no video track");
  add(`${width}×${height} ${FORMATS[format].label}`, facts.displayWidth === width && facts.displayHeight === height, `${facts.displayWidth}×${facts.displayHeight}`);
  add("Every frame encoded", facts.videoPackets === timeline.frames, `${facts.videoPackets} of ${timeline.frames}`);
  add("Timestamps only increase", facts.timestampsIncrease, facts.timestampsIncrease ? "yes" : "no");
  add("Keyframe at each item", facts.keyframes >= timeline.segments.length, `${facts.keyframes} keyframes`);
  add("Expected length", Math.abs(facts.duration - timeline.seconds) <= DURATION_TOLERANCE_SECONDS, `${facts.duration.toFixed(2)} s of ${timeline.seconds.toFixed(2)} s`);
  add("Every item decodes", facts.decodedSegments === timeline.segments.length, `${facts.decodedSegments} of ${timeline.segments.length}`);
  if (expectAudio) {
    add("AAC audio", !!facts.audioCodec && facts.audioCodec.startsWith("mp4a.40"), facts.audioCodec ?? "no audio track");
    const ad = facts.audioDuration;
    add("Audio covers the video", ad !== null && Math.abs(ad - timeline.seconds) <= DURATION_TOLERANCE_SECONDS, ad === null ? "unknown" : `${ad.toFixed(2)} s`);
  } else add("Video-only (no AAC encoder)", facts.audioCodec === null, facts.audioCodec ?? "no audio track, as labelled");
  return checks;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** 83.4 → "1:23.4" ; 9 → "0:09.0" */
export function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(1).padStart(4, "0")}`;
}
