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

/** Owner-approved limits (V1.2, accepted on Samsung): two minutes / 40 items. */
export const MAX_MONTAGE_SECONDS = 120;
export const MAX_ITEMS = 40;

export interface Limits { seconds: number; items: number }
export function currentLimits(): Limits {
  return { seconds: MAX_MONTAGE_SECONDS, items: MAX_ITEMS };
}
export const MIN_VIDEO_SECONDS = 0.5;
/** Videos are read from the phone in pieces (never copied whole), so this guards the gallery picker, not memory. */
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 25 * 1024 * 1024;
/** Music is decoded whole into memory, so it keeps a tighter limit. */
export const MUSIC_MAX_BYTES = 40 * 1024 * 1024;

export const IMAGE_SECONDS_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10] as const;
export const PHOTO_PRESET_SECONDS = [1, 2, 3, 4, 5] as const;
export const MIN_IMAGE_SECONDS = 0.5;
export const MAX_IMAGE_SECONDS = 30;
export const DEFAULT_IMAGE_SECONDS = 4;
export const TITLE_SECONDS_CHOICES = [2, 3, 4, 5] as const;
export const DEFAULT_TITLE_SECONDS = 3;
export const FADE_SECONDS = 1.5;
export const MAX_CROP = 0.45;
export const CAPTION_MAX_LENGTH = 90;

/** Fractions of the source removed from each edge (0 = none). */
export interface Crop { top: number; bottom: number; left: number; right: number }
export const NO_CROP: Crop = { top: 0, bottom: 0, left: 0, right: 0 };

/**
 * How an item sits in the output frame. Fit shows all of it (the default); Fill covers the frame, centred;
 * Custom uses `zoom` (1 = Fit size) and `x`/`y` alignment (0 = left/top edge, 0.5 = centred, 1 = right/bottom edge).
 */
export type FrameMode = "fit" | "fill" | "custom";
export interface Framing { mode: FrameMode; zoom: number; x: number; y: number }
export const FIT: Framing = { mode: "fit", zoom: 1, x: 0.5, y: 0.5 };

/** Display size (after rotation/orientation), the edge crop, and the framing in the output. */
interface BaseItem { id: string; file: File; caption: string; width: number; height: number; crop: Crop; framing: Framing }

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

/** Slow camera movement over a photograph (V1.3). Absent = "none" = the original draw-once still. */
export type PhotoMotion =
  | "none" | "zoomIn" | "zoomOut" | "panLeft" | "panRight" | "panUp" | "panDown" | "cinematic"
  // V1.3 Stage B: playful movement of the whole photograph
  | "bounce" | "shake" | "wobble" | "swing" | "pulse" | "spin" | "dance" | "punch";
export type MotionIntensity = "gentle" | "normal" | "wild";
export const MOTION_INTENSITIES: readonly { value: MotionIntensity; label: string }[] = [
  { value: "gentle", label: "Gentle" },
  { value: "normal", label: "Normal" },
  { value: "wild", label: "Wild" },
];
export const PHOTO_MOTIONS: readonly { value: PhotoMotion; label: string }[] = [
  { value: "none", label: "None" },
  { value: "zoomIn", label: "Zoom in" },
  { value: "zoomOut", label: "Zoom out" },
  { value: "panLeft", label: "Pan left" },
  { value: "panRight", label: "Pan right" },
  { value: "panUp", label: "Pan up" },
  { value: "panDown", label: "Pan down" },
  { value: "cinematic", label: "Cinematic" },
  { value: "bounce", label: "Bounce" },
  { value: "shake", label: "Shake" },
  { value: "wobble", label: "Wobble" },
  { value: "swing", label: "Swing" },
  { value: "pulse", label: "Pulse" },
  { value: "spin", label: "Spin" },
  { value: "dance", label: "Dance" },
  { value: "punch", label: "Punch-in" },
];
/** Camera moves (Stage A) and playful effects (Stage B), for grouping in the interface. */
export const CAMERA_MOTIONS: readonly PhotoMotion[] = ["zoomIn", "zoomOut", "panLeft", "panRight", "panUp", "panDown", "cinematic"];
export const FUN_MOTIONS: readonly PhotoMotion[] = ["bounce", "shake", "wobble", "swing", "pulse", "spin", "dance", "punch"];

export interface ImageItem extends BaseItem {
  kind: "image";
  seconds: number;
  motion?: PhotoMotion;
  /** Strength of a playful effect; absent = "normal". Zoom and pan ignore it. */
  intensity?: MotionIntensity;
}

export function intensityOf(item: MediaItem): MotionIntensity {
  return item.kind === "image" && MOTION_INTENSITIES.some((m) => m.value === item.intensity) ? (item.intensity as MotionIntensity) : "normal";
}

export function motionOf(item: MediaItem): PhotoMotion {
  if (item.kind !== "image") return "none";
  return PHOTO_MOTIONS.some((m) => m.value === item.motion) ? (item.motion as PhotoMotion) : "none";
}

export type MediaItem = VideoItem | ImageItem;

/** `colour` is an optional custom text colour (#rrggbb); absent = the built-in title colours. */
export type TitleStyle = "classic" | "normal" | "bold" | "italic" | "elegant" | "cinematic" | "sportsBold";
export const TITLE_STYLES: readonly { value: TitleStyle; label: string }[] = [
  { value: "classic", label: "Classic" },
  { value: "normal", label: "Normal" },
  { value: "bold", label: "Bold" },
  { value: "italic", label: "Italic" },
  { value: "elegant", label: "Elegant" },
  { value: "cinematic", label: "Cinematic" },
  { value: "sportsBold", label: "Sports Bold" },
];
/**
 * `style` absent = Classic (the original look). `underline` absent = on (the original green line);
 * new titles are created with it off.
 */
export interface TitleCard { enabled: boolean; text: string; subtitle: string; seconds: number; colour?: string; style?: TitleStyle; underline?: boolean }

/** Presets for the custom colour pickers. */
export const TEXT_COLOUR_PRESETS: readonly { hex: string; name: string }[] = [
  { hex: "#ffffff", name: "White" },
  { hex: "#7cff72", name: "Green" },
  { hex: "#facc15", name: "Yellow" },
  { hex: "#ef4444", name: "Red" },
  { hex: "#60a5fa", name: "Blue" },
  { hex: "#f472b6", name: "Pink" },
  { hex: "#111111", name: "Black" },
];

/** "#abc" / "#AABBCC" -> "#aabbcc"; anything else -> null (callers fall back to the default colours). */
export function normalizeHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `#${h.length === 3 ? h.split("").map((c) => c + c).join("") : h}`;
}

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

export type GradientId = "cinematic" | "warm" | "cool" | "festive";
export type SceneId = "christmas" | "halloween" | "celebration";
/**
 * "brand" = the PáircVision navy (the original); "image" = the picked background photo (`MontageProject.backgroundImage`);
 * `custom:#rrggbb` = a picked colour. Anything unrecognised is treated as "brand" (see normalizeBackground).
 */
export type Background = "brand" | "black" | "white" | "red" | "green" | "blue" | "image" | `custom:${string}` | `gradient:${GradientId}` | `scene:${SceneId}`;

export const SOLID_BACKGROUNDS: readonly { id: Background; label: string; hex: string | null }[] = [
  { id: "brand", label: "PáircVision navy", hex: null },
  { id: "black", label: "Black", hex: "#000000" },
  { id: "white", label: "White", hex: "#ffffff" },
  { id: "red", label: "Red", hex: "#b91c1c" },
  { id: "green", label: "Green", hex: "#15803d" },
  { id: "blue", label: "Blue", hex: "#1d4ed8" },
];
export const GRADIENT_BACKGROUNDS: readonly { id: GradientId; label: string; stops: readonly string[] }[] = [
  { id: "cinematic", label: "Dark cinematic", stops: ["#0f0c29", "#302b63", "#24243e"] },
  { id: "warm", label: "Warm", stops: ["#7a1f1f", "#e8590c", "#f6b73c"] },
  { id: "cool", label: "Cool", stops: ["#0f2027", "#203a43", "#2c5364"] },
  { id: "festive", label: "Festive", stops: ["#0b3d1e", "#145a2c", "#8b1a1a"] },
];
export const SCENE_BACKGROUNDS: readonly { id: SceneId; label: string }[] = [
  { id: "christmas", label: "Christmas" },
  { id: "halloween", label: "Halloween" },
  { id: "celebration", label: "Celebration" },
];

/** Returns a valid Background; unknown or malformed values fall back to the PáircVision navy. */
export function normalizeBackground(b: unknown): Background {
  if (typeof b !== "string") return "brand";
  if (SOLID_BACKGROUNDS.some((s) => s.id === b) || b === "image") return b as Background;
  if (b.startsWith("custom:")) { const hex = normalizeHex(b.slice(7)); return hex ? `custom:${hex}` : "brand"; }
  if (b.startsWith("gradient:") && GRADIENT_BACKGROUNDS.some((g) => `gradient:${g.id}` === b)) return b as Background;
  if (b.startsWith("scene:") && SCENE_BACKGROUNDS.some((c) => `scene:${c.id}` === b)) return b as Background;
  return "brand";
}

/** A photograph chosen as the background: an in-memory snapshot (same safe route as photo items). */
export interface BackgroundImage { file: File; width: number; height: number }

export type CaptionPreset = "standard" | "bold" | "banner" | "signature";
export type CaptionSize = "small" | "medium" | "large";
export type CaptionPosition = "top" | "middle" | "bottom";
export type CaptionColour = "white" | "green" | "whiteGreen" | "custom";
/** One caption look for the whole montage. The default is the original caption style. */
export interface CaptionStyle { preset: CaptionPreset; size: CaptionSize; position: CaptionPosition; colour: CaptionColour; /** Used only when colour is "custom". */ customColour?: string }
export const DEFAULT_CAPTION_STYLE: CaptionStyle = { preset: "standard", size: "medium", position: "bottom", colour: "white" };

export interface MontageProject {
  items: MediaItem[];
  captionStyle: CaptionStyle;
  opening: TitleCard;
  closing: TitleCard;
  format: OutputFormat;
  background: Background;
  backgroundImage?: BackgroundImage | null;
  branding: boolean;
  audio: AudioSettings;
}

export function emptyProject(): MontageProject {
  return {
    items: [],
    captionStyle: DEFAULT_CAPTION_STYLE,
    opening: { enabled: false, text: "", subtitle: "", seconds: DEFAULT_TITLE_SECONDS, style: "classic", underline: false },
    closing: { enabled: false, text: "PáircVision", subtitle: "", seconds: DEFAULT_TITLE_SECONDS, style: "classic", underline: false },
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

/** Zoom (relative to Fit) at which the source just covers the frame. */
export function fillZoom(srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number): number {
  if (!(srcWidth > 0 && srcHeight > 0)) return 1;
  const a = frameWidth / srcWidth, b = frameHeight / srcHeight;
  return Math.max(a, b) / Math.min(a, b);
}

export function maxZoom(srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number): number {
  return Math.max(4, fillZoom(srcWidth, srcHeight, frameWidth, frameHeight) * 2);
}

/** The zoom and alignment actually used for a framing in this frame. */
export function resolveFraming(f: Framing, srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number): Framing {
  if (f.mode === "fit") return FIT;
  if (f.mode === "fill") return { mode: "fill", zoom: fillZoom(srcWidth, srcHeight, frameWidth, frameHeight), x: 0.5, y: 0.5 };
  const c01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5));
  const zoom = Math.min(maxZoom(srcWidth, srcHeight, frameWidth, frameHeight), Math.max(1, Number.isFinite(f.zoom) ? f.zoom : 1));
  return { mode: "custom", zoom, x: c01(f.x), y: c01(f.y) };
}

/**
 * Where the (cropped) source is drawn in the frame. Always one uniform scale, so media is never stretched;
 * the rectangle may extend past the frame (the canvas clips it). Fit is exactly `containRect`.
 */
export function frameRect(srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number, framing: Framing): Rect {
  const f = resolveFraming(framing, srcWidth, srcHeight, frameWidth, frameHeight);
  if (f.mode === "fit" || !(srcWidth > 0 && srcHeight > 0)) return containRect(srcWidth, srcHeight, frameWidth, frameHeight);
  const scale = Math.min(frameWidth / srcWidth, frameHeight / srcHeight) * f.zoom;
  const width = Math.round(srcWidth * scale);
  const height = Math.round(srcHeight * scale);
  return { x: Math.round((frameWidth - width) * f.x) || 0, y: Math.round((frameHeight - height) * f.y) || 0, width, height };
}

/**
 * Zooms a framing by `factor` around output point (ax, ay), then moves it by (dx, dy) output pixels, as a pinch does.
 * The point under the fingers stays under them; the result is clamped so media never leaves the frame edges.
 */
export function zoomFramingAt(f: Framing, factor: number, ax: number, ay: number, dx: number, dy: number, srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number): Framing {
  const r = resolveFraming(f, srcWidth, srcHeight, frameWidth, frameHeight);
  const d0 = frameRect(srcWidth, srcHeight, frameWidth, frameHeight, { ...r, mode: "custom" });
  const zoom = resolveFraming({ mode: "custom", zoom: r.zoom * (Number.isFinite(factor) && factor > 0 ? factor : 1), x: 0.5, y: 0.5 }, srcWidth, srcHeight, frameWidth, frameHeight).zoom;
  const d1 = frameRect(srcWidth, srcHeight, frameWidth, frameHeight, { mode: "custom", zoom, x: 0.5, y: 0.5 });
  const left = ax + dx - (ax - d0.x) * (d1.width / Math.max(1, d0.width));
  const top = ay + dy - (ay - d0.y) * (d1.height / Math.max(1, d0.height));
  const align = (pos: number, span: number, keep: number) => (Math.abs(span) < 1 ? keep : Math.min(1, Math.max(0, pos / span)));
  return { mode: "custom", zoom, x: align(left, frameWidth - d1.width, r.x), y: align(top, frameHeight - d1.height, r.y) };
}

/** Moves a framing by a drag of (dx, dy) output pixels (switching it to Custom). */
export function panFraming(f: Framing, dx: number, dy: number, srcWidth: number, srcHeight: number, frameWidth: number, frameHeight: number): Framing {
  return zoomFramingAt(f, 1, 0, 0, dx, dy, srcWidth, srcHeight, frameWidth, frameHeight);
}

/** Source rectangle (display pixels) and destination for one item, after its edge crop and framing. */
export interface ItemPlacement { src: Rect; dest: Rect }
export function placeItem(item: Pick<BaseItem, "width" | "height" | "crop" | "framing">, frameWidth: number, frameHeight: number): ItemPlacement {
  const src = cropSourceRect(item.width, item.height, item.crop);
  return { src, dest: frameRect(src.width, src.height, frameWidth, frameHeight, item.framing) };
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

export function checkProject(p: MontageProject, limits: Limits = currentLimits()): Problem[] {
  const problems: Problem[] = [];
  if (p.items.length === 0) problems.push({ field: "items", message: "Add at least one video or image." });
  if (p.items.length > limits.items) problems.push({ field: "items", message: `Up to ${limits.items} items per montage.` });
  for (const it of p.items) {
    const limit = it.kind === "video" ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES;
    if (it.file.size > limit) problems.push({ field: it.id, message: `${it.file.name} is ${formatBytes(it.file.size)}; the limit is ${formatBytes(limit)}.` });
    if (it.kind === "video" && itemSeconds(it) < MIN_VIDEO_SECONDS) problems.push({ field: it.id, message: `${it.file.name}: keep at least ${MIN_VIDEO_SECONDS} s.` });
  }
  if (p.background === "image") {
    if (!p.backgroundImage) problems.push({ field: "background", message: "Choose a background photo, or pick another background." });
    else if (p.backgroundImage.file.size > IMAGE_MAX_BYTES) problems.push({ field: "background", message: `The background photo is ${formatBytes(p.backgroundImage.file.size)}; the limit is ${formatBytes(IMAGE_MAX_BYTES)}.` });
  }
  if (p.opening.enabled && !p.opening.text.trim()) problems.push({ field: "titles", message: "Type the opening title, or turn it off." });
  if (p.closing.enabled && !p.closing.text.trim()) problems.push({ field: "titles", message: "Type the closing title, or turn it off." });
  const seconds = planTimeline(p).seconds;
  if (seconds > limits.seconds + 1e-6) problems.push({ field: "duration", message: `The montage is ${formatClock(seconds)}; the limit is ${formatClock(limits.seconds)}. Trim videos or shorten images.` });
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
  /** Duration written in the MP4 header (moov/mvhd), which players and share targets show; null if missing. */
  headerDuration: number | null;
}

/**
 * Reads the movie duration from the MP4 header (moov → mvhd) using only small reads, so a truncated or missing
 * duration in the file metadata is caught even when every frame is present.
 */
export async function readMp4HeaderDuration(read: (offset: number, length: number) => Promise<Uint8Array>, size: number): Promise<number | null> {
  const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  const u64 = (b: Uint8Array, o: number) => u32(b, o) * 2 ** 32 + u32(b, o + 4);
  const type = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const boxes = async function* (start: number, end: number) {
    for (let at = start; at + 8 <= end; ) {
      const h = await read(at, 16);
      if (h.length < 8) return;
      let len = u32(h, 0), head = 8;
      if (len === 1 && h.length >= 16) { len = u64(h, 8); head = 16; } else if (len === 0) len = end - at;
      if (len < head) return;
      yield { type: type(h, 4), body: at + head, end: Math.min(end, at + len) };
      at += len;
    }
  };
  for await (const top of boxes(0, size)) {
    if (top.type !== "moov") continue;
    for await (const box of boxes(top.body, top.end)) {
      if (box.type !== "mvhd") continue;
      const b = await read(box.body, 32);
      const v1 = b[0] === 1;
      if (b.length < (v1 ? 32 : 20)) return null;
      const timescale = u32(b, v1 ? 20 : 12);
      const duration = v1 ? u64(b, 24) : u32(b, 16);
      return timescale > 0 ? duration / timescale : null;
    }
    return null;
  }
  return null;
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
  add("Length in file header", facts.headerDuration !== null && Math.abs(facts.headerDuration - timeline.seconds) <= DURATION_TOLERANCE_SECONDS, facts.headerDuration === null ? "missing" : `${facts.headerDuration.toFixed(2)} s`);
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

/** Rough size of the finished MP4 (video + audio bitrate, with 10 % container/overhead margin). */
export function estimateOutputBytes(seconds: number): number {
  return Math.ceil((seconds * (VIDEO_BITRATE + AUDIO_BITRATE)) / 8 * 1.1);
}

/** A readable message when the browser says there is clearly not enough storage for the MP4, else null. */
export function storageShortfall(estimate: { quota?: number; usage?: number } | null | undefined, seconds: number): string | null {
  if (!estimate || typeof estimate.quota !== "number" || typeof estimate.usage !== "number") return null;
  const need = estimateOutputBytes(seconds);
  const free = estimate.quota - estimate.usage;
  if (free >= need * 1.5) return null;
  return `Not enough free storage on this phone for the MP4: about ${formatBytes(need)} is needed and about ${formatBytes(Math.max(0, free))} is free. Free some space and try again.`;
}

/** Number of photographs, and the project length if every one of them lasted `seconds`. Nothing is changed. */
export function photoDurationPreview(p: Pick<MontageProject, "items" | "opening" | "closing">, seconds: number): { photos: number; totalAfter: number } {
  const photos = p.items.filter((i) => i.kind === "image").length;
  const swapped = { ...p, items: p.items.map((i) => (i.kind === "image" ? { ...i, seconds } : i)) };
  return { photos, totalAfter: planTimeline(swapped).seconds };
}

/** Sets the motion of every photograph; videos, order, durations, framing, captions and titles are untouched. */
export function applyPhotoMotion(p: MontageProject, motion: PhotoMotion, intensity: MotionIntensity = "normal"): MontageProject {
  return { ...p, items: p.items.map((i) => (i.kind === "image" ? setMotion(i, motion, intensity) : i)) };
}
/** "none" removes both fields; "normal" intensity is stored as absent, so untouched and reset photos compare equal. */
export function setMotion(i: ImageItem, motion: PhotoMotion, intensity: MotionIntensity): ImageItem {
  const { motion: _m, intensity: _i, ...rest } = i;
  if (motion === "none") return rest;
  return intensity === "normal" ? { ...rest, motion } : { ...rest, motion, intensity };
}
export const photoCount = (p: Pick<MontageProject, "items">) => p.items.filter((i) => i.kind === "image").length;

/** Sets every photograph's duration; videos, order, captions, framing and titles are untouched. */
export function applyPhotoDuration(p: MontageProject, seconds: number): MontageProject {
  return { ...p, items: p.items.map((i) => (i.kind === "image" ? { ...i, seconds } : i)) };
}

/** A usable custom duration (0.5–30 s, in half-second steps) or null. */
export function parsePhotoSeconds(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  if (!Number.isFinite(n) || n < MIN_IMAGE_SECONDS || n > MAX_IMAGE_SECONDS) return null;
  return Math.round(n * 2) / 2;
}
