// Internal Montage Maker — /internal/montage-maker (Internal launcher only).
// Videos, images and title cards from the phone's gallery → one H.264/AAC MP4
// made on this phone; nothing is uploaded. Save / Share reuse the Match
// Clipper helpers (clip-share.ts) and the shared downloadClipBlob, unchanged.
import { perfReportLines } from "./montage-perf";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { makeClipFile, shareClipFile, shareOutcomeMessage, shareSupport } from "../internal-match-clipper/clip-share";
import { downloadClipBlob } from "../features/shared/mediaClipExport";
import {
  CAPTION_MAX_LENGTH,
  DEFAULT_IMAGE_SECONDS,
  PHOTO_PRESET_SECONDS,
  MIN_IMAGE_SECONDS,
  MAX_IMAGE_SECONDS,
  applyPhotoDuration,
  parsePhotoSeconds,
  photoDurationPreview,
  FIT,
  FORMATS,
  IMAGE_SECONDS_CHOICES,
  MAX_CROP,
  currentLimits,
  GRADIENT_BACKGROUNDS,
  SCENE_BACKGROUNDS,
  SOLID_BACKGROUNDS,
  normalizeBackground,
  TITLE_STYLES,
  storageShortfall,
  MIN_VIDEO_SECONDS,
  NO_CROP,
  TITLE_SECONDS_CHOICES,
  checkProject,
  applyPhotoMotion,
  CAMERA_MOTIONS,
  FUN_MOTIONS,
  MOTION_INTENSITIES,
  intensityOf,
  setMotion,
  type MotionIntensity,
  motionOf,
  PHOTO_MOTIONS,
  type PhotoMotion,
  clampCrop,
  emptyProject,
  formatBytes,
  formatClock,
  formatSeconds,
  hasCrop,
  itemSeconds,
  musicWindow,
  panFraming,
  placeItem,
  normalizeHex,
  TEXT_COLOUR_PRESETS,
  zoomFramingAt,
  planTimeline,
  resolveFraming,
  maxZoom,
  type AudioSettings,
  type Background,
  type CaptionColour,
  type CaptionPosition,
  type CaptionPreset,
  type CaptionSize,
  type CaptionStyle,
  type FrameMode,
  type Framing,
  type Crop,
  type MediaItem,
  type MontageProject,
  type MusicTrack,
  type OutputFormat,
  type TitleCard,
  type VideoItem,
} from "./montage-plan";
import { takeInterruptedRun } from "./montage-storage";
import { NO_MOTION, buildPhotoLayer, drawMovedItem, drawMovedLayer, motionAt, seedOf, usesPhotoLayer, type PhotoLayer } from "./montage-motion";
import { cleanStaleStaged, isStaged, releaseStaged, stageFile, type StageResult } from "./montage-staging";
import { drawBackground, drawCaption, drawWatermark } from "./montage-compose";
import type { BackgroundPicture } from "./montage-background";
import { loadCoverFonts } from "../internal-matchday-pack/matchday-cover-fonts";
import { useReportBusy, useWorkspace } from "../internal-paircreations/workspace-context";
import { forgetMusicPreview, playMusicPreview, type MusicPlayback } from "./music-preview";
import type { Capabilities, ProbedImage, ProbedMusic, ProbedVideo, RenderProgress, RenderRequest, RenderResult } from "./montage-render";

export interface MakerEngine {
  probe(): Promise<Capabilities>;
  /** Private copy of a gallery video (optional: absent = use the picked reference as is). */
  stageVideo?(file: File): Promise<StageResult>;
  probeVideo(file: File): Promise<ProbedVideo>;
  probeImage(file: File): Promise<ProbedImage>;
  probeMusic(file: File): Promise<ProbedMusic>;
  previewFrame(project: MontageProject, segIndex: number): Promise<Blob | null>;
  render(req: RenderRequest, onProgress: (p: RenderProgress) => void, signal: AbortSignal): Promise<RenderResult>;
  playMusic(music: MusicTrack, audio: AudioSettings, montageSeconds: number): Promise<MusicPlayback>;
  cleanup(): Promise<unknown>;
  takeInterruptedRun(): number | null;
}

const lib = () => import("./montage-render");
const realEngine: MakerEngine = {
  probe: async () => (await lib()).probeCapabilities(),
  stageVideo: stageFile,
  probeVideo: async (f) => (await lib()).probeVideo(f),
  probeImage: async (f) => (await lib()).probeImage(f),
  probeMusic: async (f) => (await lib()).probeMusic(f),
  previewFrame: async (p, i) => (await lib()).previewFrame(p, i),
  render: async (req, onProgress, signal) => (await lib()).renderMontage(req, onProgress, signal),
  playMusic: playMusicPreview,
  cleanup: async () => (await lib()).cleanupExports(),
  takeInterruptedRun,
};

const PHASE_LABEL: Record<RenderProgress["phase"], string> = {
  preparing: "Preparing",
  audio: "Mixing sound",
  video: "Encoding video",
  finalising: "Finishing MP4",
  verifying: "Checking MP4",
};

const yesNo = (v: boolean | null) => (v === null ? "unknown" : v ? "yes" : "no");

export function capabilityLines(c: Capabilities): string[] {
  return [
    `WebCodecs: ${yesNo(c.webCodecs)} · OfflineAudioContext: ${yesNo(c.offlineAudio)} · OPFS: ${yesNo(c.opfs)}`,
    `H.264 portrait 1080×1920: ${yesNo(c.avc.portrait)} · hardware: ${yesNo(c.avcPortraitHardware)}`,
    `H.264 square 1080×1080: ${yesNo(c.avc.square)} · landscape 1920×1080: ${yesNo(c.avc.landscape)}`,
    `AAC encoder (native): ${yesNo(c.aacNative)}`,
    `Device memory: ${c.deviceMemoryGb ?? "?"} GB · CPU cores: ${c.cores ?? "?"}`,
    `Browser: ${c.userAgent}`,
  ];
}

export function chooseLayout(format: OutputFormat, caps: Capabilities | null): "native" | "rotated" | null {
  if (!caps) return null;
  if (caps.avc[format]) return "native";
  if (format === "portrait" && caps.avc.landscape) return "rotated";
  return null;
}

/** Memory and storage facts for long-montage trials (Chromium-only heap numbers; absent elsewhere). */
export async function deviceSnapshot(): Promise<string> {
  const parts: string[] = [];
  const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  if (mem) parts.push(`JS heap ${formatBytes(mem.usedJSHeapSize)} of ${formatBytes(mem.jsHeapSizeLimit)}`);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  if (est?.quota !== undefined && est.usage !== undefined) parts.push(`storage used ${formatBytes(est.usage)} of ${formatBytes(est.quota)}`);
  return parts.length ? parts.join(", ") : "not available on this browser";
}

/** The sound settings the file was actually made with, and a flag if the project has been changed since. */
export function renderedSoundLines(result: RenderResult, now: MontageProject["audio"]): string[] {
  const r = result.renderedAudio;
  if (!r) return [];
  const lines = [`Sound as rendered: video ${Math.round(r.videoVolume * 100)}%, music ${r.musicName ? `${r.musicName} at ${Math.round(r.musicVolume * 100)}%` : "none"}, fade in ${r.fadeIn ? "on" : "off"}, fade out ${r.fadeOut ? "on" : "off"}.`];
  const changed = Math.round(r.videoVolume * 100) !== Math.round(now.videoVolume * 100) || Math.round(r.musicVolume * 100) !== Math.round(now.musicVolume * 100) || (now.music?.file.name ?? null) !== r.musicName;
  if (changed) lines.push("Note: the Sound line above is the project NOW; it was changed after this render. The file used the 'as rendered' values.");
  return lines;
}

export function reportText(caps: Capabilities | null, project: MontageProject, result: RenderResult | null, error: string | null, deviceNote: string | null = null, limits: { seconds: number; items: number } | null = null): string {
  const lines = ["PáircCreations report", new Date().toISOString(), ""];
  if (caps) lines.push(...capabilityLines(caps), "");
  const t = planTimeline(project);
  lines.push(`Project: ${FORMATS[project.format].label}, ${project.items.length} items, ${t.seconds.toFixed(2)} s, background ${project.background}, branding ${project.branding ? "on" : "off"}`);
  const cs = project.captionStyle;
  lines.push(`Captions: ${cs.preset}, ${cs.size}, ${cs.position}, ${cs.colour}`);
  if (project.opening.enabled) lines.push(`Opening title: ${project.opening.seconds} s`);
  for (const it of project.items) {
    if (it.kind === "video") lines.push(`Video ${it.file.name} (${formatBytes(it.file.size)}, ${it.width}×${it.height}, rot ${it.rotation}, ${it.codec ?? "?"}) ${(it.trimStart - it.sourceStart).toFixed(1)}–${(it.trimEnd - it.sourceStart).toFixed(1)} s, sound ${it.hasAudio ? (it.keepAudio ? "kept" : "muted") : "none"}, source ${isStaged(it.file) ? "private copy" : "gallery reference"}${frameNote(it)}`);
    else lines.push(`Image ${it.file.name} (${formatBytes(it.file.size)}, ${it.width}×${it.height}) ${it.seconds} s${motionOf(it) === "none" ? "" : `, motion ${motionOf(it)}${FUN_MOTIONS.includes(motionOf(it)) ? ` (${intensityOf(it)})` : ""}`}${frameNote(it)}`);
  }
  if (project.closing.enabled) lines.push(`Closing title: ${project.closing.seconds} s`);
  const a = project.audio;
  lines.push(`Sound (project now): video ${Math.round(a.videoVolume * 100)}%, music ${a.music ? `${a.music.file.name} (${formatBytes(a.music.file.size)}, ${a.music.duration.toFixed(1)} s) from ${a.music.start.toFixed(1)} s at ${Math.round(a.musicVolume * 100)}%, loop ${a.music.loop ? "on" : "off"}` : "none"}, fade in ${a.fadeIn ? "on" : "off"}, fade out ${a.fadeOut ? "on" : "off"}`);
  if (limits) lines.push(`Limits in force: ${limits.seconds} s / ${limits.items} items.`);
  if (deviceNote) lines.push(`After the last render: ${deviceNote}.`);
  if (error) lines.push("", `Error: ${error}`);
  if (result) {
    const tm = result.timings;
    lines.push(
      "",
      `Output: ${formatBytes(result.blob.size)}, ${result.timeline.seconds.toFixed(2)} s, ${result.layout} layout, stored in ${result.storage}`,
      `Encoder: ${result.encoderConfig ?? "?"}`,
      ...result.audioNotes.map((n) => `Audio: ${n}`),
      `Time: total ${formatSeconds(tm.totalMs)} (sound ${formatSeconds(tm.audioMs)}, video ${formatSeconds(tm.videoMs)}, finish ${formatSeconds(tm.finaliseMs)}, check ${formatSeconds(tm.verifyMs)})`,
      `JS heap peak: ${result.heapPeakBytes === null ? "not reported" : formatBytes(result.heapPeakBytes)}`,
      ...renderedSoundLines(result, a),
      ...(result.perf ? ["Performance:", ...perfReportLines(result.perf).map((l) => `  ${l}`)] : []),
      "Checks:",
      ...result.checks.map((c) => `  ${c.pass ? "PASS" : "FAIL"} ${c.name}: ${c.detail}`),
    );
  }
  return lines.join("\n");
}

let nextId = 1;
const newId = () => `m${nextId++}`;

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** The decoded background photo (decoded once, shared by every preview canvas). */
const BackgroundPictureContext = createContext<BackgroundPicture | null>(null);

export default function MontageMakerScreen({ engine = realEngine }: { engine?: MakerEngine }) {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [capsError, setCapsError] = useState<string | null>(null);
  const [project, setProject] = useState<MontageProject>(emptyProject);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<string | null>(null);
  const [addErrors, setAddErrors] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ key: string; url: string | null; busy: boolean } | null>(null);
  const [progress, setProgress] = useState<RenderProgress | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<RenderResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [interrupted, setInterrupted] = useState<number | null>(null);
  /** The item whose file the last export could not read, so only that file needs replacing. */
  const [failedId, setFailedId] = useState<string | null>(null);
  const [replaceNote, setReplaceNote] = useState<string | null>(null);
  const [mediaOpenKey, setMediaOpenKey] = useState(0);
  const [wakeNote, setWakeNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const checkingRef = useRef(false);
  /** Session default for newly added photographs (the Photo Duration control). */
  const [photoSeconds, setPhotoSeconds] = useState<number>(DEFAULT_IMAGE_SECONDS);
  const [photoCustom, setPhotoCustom] = useState(false);
  const [customText, setCustomText] = useState("");
  const [motionChoice, setMotionChoice] = useState<PhotoMotion>("zoomIn");
  const [motionIntensity, setMotionIntensity] = useState<MotionIntensity>("normal");
  const [bgPicture, setBgPicture] = useState<ImageBitmap | null>(null);
  const [bgError, setBgError] = useState<string | null>(null);
  const [bgBusy, setBgBusy] = useState(false);
  const [deviceNote, setDeviceNote] = useState<string | null>(null);
  const [musicPreview, setMusicPreview] = useState<"off" | "loading" | "playing">("off");
  const [musicError, setMusicError] = useState<string | null>(null);
  const playbackRef = useRef<{ playback: MusicPlayback | null } | null>(null);
  const thumbsRef = useRef(thumbs);
  thumbsRef.current = thumbs;
  const busy = progress !== null;
  const workspace = useWorkspace();
  useReportBusy(busy);

  useEffect(() => {
    let live = true;
    setInterrupted(engine.takeInterruptedRun());
    void engine.cleanup().catch(() => undefined);
    void cleanStaleStaged().catch(() => undefined);
    engine.probe().then(
      (c) => live && setCaps(c),
      (e) => live && setCapsError(String((e as Error)?.message ?? e)),
    );
    return () => {
      live = false;
      abortRef.current?.abort();
      Object.values(thumbsRef.current).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [engine]);

  const timeline = useMemo(() => planTimeline(project), [project]);

  // Decode the background photo once when it is chosen (not per preview, never per frame).
  const bgFile = project.backgroundImage?.file ?? null;
  useEffect(() => {
    if (!bgFile || typeof createImageBitmap !== "function") { setBgPicture(null); return; }
    let live = true;
    let made: ImageBitmap | null = null;
    void createImageBitmap(bgFile, { imageOrientation: "from-image" }).then(
      (b) => { if (!live) { b.close(); return; } made = b; setBgPicture(b); },
      () => live && setBgPicture(null),
    );
    return () => { live = false; made?.close(); };
  }, [bgFile]);

  const pickBackgroundPhoto = async (picked: File | null) => {
    if (!picked) return;
    setBgError(null);
    setBgBusy(true);
    try {
      const im = await engine.probeImage(picked); // size checked before reading; in-memory snapshot, like photo items
      edit((p) => ({ ...p, background: "image", backgroundImage: { file: im.file, width: im.width, height: im.height } }));
    } catch (e) {
      setBgError(String((e as Error)?.message ?? e));
    } finally {
      setBgBusy(false);
    }
  };
  const limits = useMemo(() => currentLimits(), []);
  const problems = useMemo(() => checkProject(project, limits), [project, limits]);
  const layout = chooseLayout(project.format, caps);
  const withAudio = !!caps?.aacNative;
  const canCreate = !busy && !adding && problems.length === 0 && !!layout;

  const previewUrl = useMemo(() => (result ? URL.createObjectURL(result.blob) : null), [result]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const shareFile = useMemo(() => (result ? makeClipFile(result.blob, `PaircVision-montage-${stamp()}.mp4`) : null), [result]);
  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url); }, [preview?.url]);

  const edit = useCallback((fn: (p: MontageProject) => MontageProject) => {
    setProject(fn);
    setResult(null);
    setPreview(null);
  }, []);

  const updateItem = (id: string, patch: Partial<VideoItem> | Partial<MediaItem>) =>
    edit((p) => ({ ...p, items: p.items.map((it) => (it.id === id ? ({ ...it, ...patch } as MediaItem) : it)) }));

  const addFiles = async (files: File[]) => {
    const errs: string[] = [];
    let count = project.items.length;
    for (const file of files) {
      if (count >= limits.items) { errs.push(`Up to ${limits.items} items — ${file.name} not added.`); continue; }
      setAdding(file.name);
      const isVideo = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(file.name);
      try {
        const id = newId();
        let item: MediaItem;
        let thumb: Blob | null;
        if (isVideo) {
          // Keep a private copy right away: the picked reference can stop being readable later (Android).
          setAdding(`${file.name} (making a private copy)`);
          const staged = engine.stageVideo ? await engine.stageVideo(file) : { file, staged: false };
          setAdding(file.name);
          let v: ProbedVideo;
          try {
            v = await engine.probeVideo(staged.file);
          } catch (err) {
            void releaseStaged(staged.file);
            throw err;
          }
          // Over the limit is allowed while editing; export stays off until the total is within it.
          const end = v.sourceEnd;
          item = { id, kind: "video", file: staged.file, caption: "", width: v.width, height: v.height, sourceStart: v.sourceStart, sourceEnd: v.sourceEnd, trimStart: v.sourceStart, trimEnd: end, hasAudio: v.hasAudio, keepAudio: v.hasAudio, rotation: v.rotation, codec: v.codec, crop: NO_CROP, framing: FIT };
          thumb = v.thumbnail;
        } else {
          const im = await engine.probeImage(file);
          item = { id, kind: "image", file: im.file, caption: "", width: im.width, height: im.height, seconds: photoSeconds, crop: NO_CROP, framing: FIT };
          thumb = im.thumbnail;
        }
        count++;
        if (thumb) {
          const url = URL.createObjectURL(thumb);
          setThumbs((t) => ({ ...t, [id]: url }));
        }
        edit((p) => ({ ...p, items: [...p.items, item] }));
      } catch (e) {
        errs.push(String((e as Error)?.message ?? e));
      }
    }
    setAdding(null);
    setAddErrors(errs);
  };

  const move = (id: string, delta: -1 | 1) =>
    edit((p) => {
      const i = p.items.findIndex((it) => it.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= p.items.length) return p;
      const items = [...p.items];
      [items[i], items[j]] = [items[j], items[i]];
      return { ...p, items };
    });

  const replaceFile = async (id: string, picked: File | undefined) => {
    const old = project.items.find((i) => i.id === id);
    if (!picked || !old) return;
    setReplaceNote(null);
    setAdding(picked.name);
    try {
      let patch: Partial<MediaItem>;
      let thumb: Blob | null;
      let note = `${picked.name} replaces ${old.file.name}. Nothing else in the project changed. Tap Create MP4 to try again.`;
      if (old.kind === "video") {
        if (!(picked.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(picked.name))) throw new Error(`${picked.name} is not a video. Pick a video to replace ${old.file.name}.`);
        setAdding(`${picked.name} (making a private copy)`);
        const staged = engine.stageVideo ? await engine.stageVideo(picked) : { file: picked, staged: false };
        let v: ProbedVideo;
        try {
          v = await engine.probeVideo(staged.file);
        } catch (err) {
          void releaseStaged(staged.file);
          throw err;
        }
        // Same recording picked again: the trim carries over. A different one starts untrimmed.
        const same = Math.abs(v.sourceEnd - v.sourceStart - (old.sourceEnd - old.sourceStart)) < 0.5;
        const trimStart = same ? Math.min(v.sourceEnd, v.sourceStart + (old.trimStart - old.sourceStart)) : v.sourceStart;
        const trimEnd = same ? Math.min(v.sourceEnd, v.sourceStart + (old.trimEnd - old.sourceStart)) : v.sourceEnd;
        if (!same) note = `${picked.name} is a different length, so its trim was reset to the whole video. ${note}`;
        patch = { file: staged.file, width: v.width, height: v.height, sourceStart: v.sourceStart, sourceEnd: v.sourceEnd, trimStart, trimEnd, hasAudio: v.hasAudio, keepAudio: v.hasAudio && old.keepAudio, rotation: v.rotation, codec: v.codec } as Partial<VideoItem>;
        thumb = v.thumbnail;
      } else {
        if (!picked.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|gif|bmp)$/i.test(picked.name)) throw new Error(`${picked.name} is not an image. Pick an image to replace ${old.file.name}.`);
        const im = await engine.probeImage(picked);
        patch = { file: im.file, width: im.width, height: im.height };
        thumb = im.thumbnail;
      }
      void releaseStaged(old.file);
      if (thumb) {
        const url = URL.createObjectURL(thumb);
        const prev = thumbs[id];
        if (prev) URL.revokeObjectURL(prev);
        setThumbs((tt) => ({ ...tt, [id]: url }));
      }
      updateItem(id, patch);
      if (failedId === id) { setFailedId(null); setError(null); }
      setReplaceNote(note);
    } catch (e) {
      setReplaceNote(String((e as Error)?.message ?? e));
    } finally {
      setAdding(null);
    }
  };

  const remove = (id: string) => {
    const gone = project.items.find((i) => i.id === id);
    if (gone) void releaseStaged(gone.file);
    if (failedId === id) { setFailedId(null); setError(null); }
    const url = thumbs[id];
    if (url) URL.revokeObjectURL(url);
    setThumbs((t) => { const n = { ...t }; delete n[id]; return n; });
    edit((p) => ({ ...p, items: p.items.filter((it) => it.id !== id) }));
  };

  const showPreview = async (key: string, segIndex: number) => {
    setPreview({ key, url: null, busy: true });
    try {
      const blob = await engine.previewFrame(project, segIndex);
      setPreview({ key, url: blob ? URL.createObjectURL(blob) : null, busy: false });
    } catch {
      setPreview({ key, url: null, busy: false });
    }
  };
  const segIndexOf = (key: string) => timeline.segments.findIndex((s) => (s.kind === "title" ? s.which === key : s.itemId === key));

  const stopMusic = useCallback(() => {
    playbackRef.current?.playback?.stop();
    playbackRef.current = null;
    setMusicPreview("off");
  }, []);

  const playMusic = async (track: MusicTrack) => {
    stopMusic();
    const run: { playback: MusicPlayback | null } = { playback: null };
    playbackRef.current = run;
    setMusicError(null);
    setMusicPreview("loading");
    try {
      const playback = await engine.playMusic(track, project.audio, timeline.seconds);
      if (playbackRef.current !== run) { playback.stop(); return; }
      run.playback = playback;
      setMusicPreview("playing");
      void playback.ended.then(() => { if (playbackRef.current === run) stopMusic(); });
    } catch (e) {
      if (playbackRef.current === run) { stopMusic(); setMusicError(String((e as Error)?.message ?? e)); }
    }
  };

  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") stopMusic(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stopMusic);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stopMusic);
      stopMusic();
      forgetMusicPreview();
    };
  }, [stopMusic]);

  const pickMusic = async (file: File | null) => {
    if (!file) return;
    setAdding(file.name);
    try {
      const m = await engine.probeMusic(file);
      edit((p) => ({ ...p, audio: { ...p.audio, music: { file: m.file, duration: m.duration, start: 0, loop: false } } }));
      setAddErrors([]);
    } catch (e) {
      setAddErrors([String((e as Error)?.message ?? e)]);
    } finally {
      setAdding(null);
    }
  };

  const create = useCallback(async () => {
    if (!layout) return;
    if (checkingRef.current) return;
    stopMusic();
    checkingRef.current = true;
    const shortfall = storageShortfall(await navigator.storage?.estimate?.().catch(() => null), timeline.seconds);
    checkingRef.current = false;
    if (shortfall) { setError(shortfall); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    setResult(null);
    setError(null);
    setFailedId(null);
    setReplaceNote(null);
    setShareMessage(null);
    setProgress({ phase: "preparing", fraction: 0 });
    const started = performance.now();
    const timer = window.setInterval(() => setElapsedMs(performance.now() - started), 250);
    // The screen wake lock is dropped by the browser whenever the page is hidden, so it is asked for again on return.
    const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
    let lock: { release(): Promise<void> } | null = null;
    const acquire = async () => {
      lock = (await nav.wakeLock?.request("screen").catch(() => null)) ?? null;
      setWakeNote(lock ? "screen wake lock held" : nav.wakeLock ? "screen wake lock refused" : "screen wake lock not supported");
    };
    const onVisible = () => { if (document.visibilityState === "visible") void acquire(); };
    document.addEventListener("visibilitychange", onVisible);
    await acquire();
    try {
      setResult(await engine.render({ project, layout, withAudio }, setProgress, controller.signal));
    } catch (e) {
      const err = e as { message?: string; cancelled?: boolean };
      setError(err?.cancelled ? "Cancelled — nothing was kept. Tap Create MP4 to try again." : String(err?.message ?? e));
      setFailedId(!err?.cancelled && (e as { itemId?: string | null })?.itemId ? (e as { itemId: string }).itemId : null);
    } finally {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
      void deviceSnapshot().then(setDeviceNote);
      setElapsedMs(performance.now() - started);
      setProgress(null);
      abortRef.current = null;
      await (lock as { release(): Promise<void> } | null)?.release().catch(() => undefined);
    }
  }, [engine, project, layout, withAudio, stopMusic, timeline.seconds]);

  const share = async () => {
    if (!shareFile) return;
    setShareMessage(shareOutcomeMessage(await shareClipFile(shareFile)));
  };

  const copyReport = async () => {
    await navigator.clipboard?.writeText(reportText(caps, project, result, error, [deviceNote, wakeNote].filter(Boolean).join("; ") || null, limits)).then(() => setCopied(true), () => setCopied(false));
  };

  const allPass = result?.checks.every((c) => c.pass) ?? false;
  const a = project.audio;
  const setAudio = (patch: Partial<MontageProject["audio"]>) => edit((p) => ({ ...p, audio: { ...p.audio, ...patch } }));
  const music = a.music;
  const lock = busy || !!adding;
  const failedItem = failedId ? project.items.find((i) => i.id === failedId) ?? null : null;
  const overLimit = timeline.seconds > limits.seconds + 1e-6;
  const photoCount = project.items.filter((i) => i.kind === "image").length;
  const summaries = {
    media: project.items.length === 0 ? "Nothing added yet" : `${project.items.length} item${project.items.length === 1 ? "" : "s"} · ${formatClock(timeline.seconds)}`,
    titles: `Opening ${project.opening.enabled ? "on" : "off"} · Closing ${project.closing.enabled ? "on" : "off"}`,
    captions: `${project.captionStyle.preset[0].toUpperCase()}${project.captionStyle.preset.slice(1)} · ${project.captionStyle.size} · ${project.captionStyle.position}`,
    format: `${FORMATS[project.format].label} · ${backgroundName(project.background)} background${project.branding ? " · watermark" : ""}`,
    sound: `Video ${Math.round(a.videoVolume * 100)}% · ${music ? `Music ${Math.round(a.musicVolume * 100)}%` : "No music"}`,
  };
  // Any change to what the music would sound like (or the montage length) stops the preview; tap Play again to hear it.
  useEffect(() => stopMusic, [a.music, a.musicVolume, a.fadeIn, a.fadeOut, timeline.seconds, stopMusic]);
  // Leaving this tab (inside the workspace) stops the music preview.
  const inactive = workspace !== null && !workspace.active;
  useEffect(() => { if (inactive) stopMusic(); }, [inactive, stopMusic]);

  return (
    <BackgroundPictureContext.Provider value={bgPicture}>
    <main style={S.page}>
      {!workspace && <a href="/internal" style={S.back}>← Internal</a>}
      {!workspace && <h1 style={S.h1}>PáircCreations</h1>}
      <p style={S.muted}>Videos, screenshots and titles → one MP4, made on this phone. Nothing is uploaded.</p>
      {interrupted !== null && <p style={S.warn} role="alert">The last render was stopped before it finished (the phone may have closed the page). Nothing was kept; try again.</p>}

      <div style={S.sticky} data-testid="total">
        <span style={overLimit ? S.badText : undefined}>Total {formatClock(timeline.seconds)}</span>
        <span style={S.mutedInline}> / {formatClock(limits.seconds)}</span>
        <span style={overLimit ? S.badText : S.mutedInline} data-testid="duration-status"> · {overLimit ? `${formatClock(timeline.seconds - limits.seconds)} over — export off` : `${formatClock(limits.seconds - timeline.seconds)} left`}</span>
        <span style={S.mutedInline}> · {project.items.length}/{limits.items} items</span>
        {photoCount > 0 && (
          <a href="#photo-duration" style={S.jump} onClick={(e) => { e.preventDefault(); setMediaOpenKey((k) => k + 1); window.setTimeout(() => document.getElementById("photo-duration")?.scrollIntoView?.({ block: "center" }), 0); }}>Photo duration</a>
        )}
        <a href="#create-mp4" style={S.jump} onClick={(e) => { e.preventDefault(); document.getElementById("create-mp4")?.scrollIntoView?.({ block: "center" }); }}>Jump to Create MP4 ↓</a>
      </div>

      <Card title="Media" id="media" summary={summaries.media} defaultOpen openKey={mediaOpenKey}>
        <label style={S.addBtn}>
          + Add videos and images
          <input
            type="file"
            accept="video/*,image/*"
            multiple
            hidden
            disabled={lock}
            aria-label="Add videos and images"
            onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void addFiles(files); }}
          />
        </label>
        <PhotoDuration
          seconds={photoSeconds}
          custom={photoCustom}
          customText={customText}
          disabled={lock}
          project={project}
          limit={limits.seconds}
          onPreset={(n) => { setPhotoCustom(false); setPhotoSeconds(n); }}
          onCustom={() => { setPhotoCustom(true); setCustomText(String(photoSeconds)); }}
          onCustomText={(t) => { setCustomText(t); const n = parsePhotoSeconds(t); if (n !== null) setPhotoSeconds(n); }}
          onApply={(n) => edit((p) => applyPhotoDuration(p, n))}
        />
        <PhotoMotionPanel
          choice={motionChoice}
          intensity={motionIntensity}
          disabled={lock}
          project={project}
          onChoice={setMotionChoice}
          onIntensity={setMotionIntensity}
          onApply={(m, i) => edit((p) => applyPhotoMotion(p, m, i))}
        />
        {adding && <p style={S.muted} role="status">Reading {adding}…</p>}
        {addErrors.map((m) => <p key={m} style={S.warn}>{m}</p>)}
        {project.items.length === 0 && <p style={S.muted}>Pick any mix of videos and images from the gallery. They play in the order shown; use ↑ ↓ to rearrange.</p>}
        <ol style={S.items}>
          {project.items.map((it, idx) => (
            <li key={it.id} style={S.item} data-testid="item">
              <div style={S.itemRow}>
                <div style={S.thumbBox}>
                  {thumbs[it.id] ? <img src={thumbs[it.id]} alt="" style={S.thumb} /> : <span style={S.mutedInline}>{it.kind}</span>}
                  <span style={S.badge}>{it.kind === "video" ? "▶" : "IMG"}</span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={S.itemName}>{idx + 1}. {it.file.name}{it.id === failedId && <span style={S.badText}> · needs replacing</span>}</div>
                  <div style={S.mutedInline}>
                    {it.kind === "video" ? "Video" : "Image"} · {formatClock(itemSeconds(it))}
                    {it.kind === "video" && (it.hasAudio ? (it.keepAudio ? " · sound on" : " · muted") : " · no sound")}
                    {it.framing.mode !== "fit" && ` · ${it.framing.mode === "fill" ? "Fill" : "Custom"}`}
                    {hasCrop(it.crop) && " · cropped"}
                    {it.caption.trim() && " · caption"}
                  </div>
                </div>
                <div style={S.itemBtns}>
                  <button type="button" style={S.icon} aria-label={`Move ${it.file.name} up`} disabled={lock || idx === 0} onClick={() => move(it.id, -1)}>↑</button>
                  <button type="button" style={S.icon} aria-label={`Move ${it.file.name} down`} disabled={lock || idx === project.items.length - 1} onClick={() => move(it.id, 1)}>↓</button>
                  <button type="button" style={S.icon} aria-label={`Remove ${it.file.name}`} disabled={lock} onClick={() => remove(it.id)}>✕</button>
                </div>
              </div>
              <button type="button" style={openId === it.id ? S.pillOn : S.pill} disabled={lock} aria-expanded={openId === it.id} onClick={() => setOpenId(openId === it.id ? null : it.id)}>{openId === it.id ? "Done" : "Edit"}</button>
              {openId === it.id && (
                <div style={S.editor}>
                  {it.kind === "video" ? <VideoTrim item={it} onChange={(patch) => updateItem(it.id, patch)} /> : (
                    <>
                      <label style={S.field}>Photo motion
                        <select value={motionOf(it)} aria-label="Photo motion" style={S.select} disabled={lock} onChange={(e) => edit((p) => ({ ...p, items: p.items.map((x) => (x.id === it.id && x.kind === "image" ? setMotion(x, e.target.value as PhotoMotion, intensityOf(x)) : x)) }))}>
                          <optgroup label="Camera moves">{["none", ...CAMERA_MOTIONS].map((m) => <option key={m} value={m}>{motionLabel(m as PhotoMotion)}</option>)}</optgroup>
                          <optgroup label="Fun effects">{FUN_MOTIONS.map((m) => <option key={m} value={m}>{motionLabel(m)}</option>)}</optgroup>
                        </select>
                      </label>
                      {FUN_MOTIONS.includes(motionOf(it)) && (
                        <label style={S.field}>Effect strength
                          <select value={intensityOf(it)} aria-label="Effect strength" style={S.select} disabled={lock} onChange={(e) => edit((p) => ({ ...p, items: p.items.map((x) => (x.id === it.id && x.kind === "image" ? setMotion(x, motionOf(x), e.target.value as MotionIntensity) : x)) }))}>
                            {MOTION_INTENSITIES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                          </select>
                        </label>
                      )}
                      {motionOf(it) !== "none" && <MotionPreview label="Preview motion" file={it.file} geometry={it} caption={it.caption} motion={motionOf(it)} intensity={intensityOf(it)} seconds={it.seconds} seedId={it.id} project={project} />}
                      <label style={S.field}>Show for
                        <select value={it.seconds} aria-label="Image duration" style={S.select} onChange={(e) => updateItem(it.id, { seconds: Number(e.target.value) })}>
                          {[...new Set<number>([...IMAGE_SECONDS_CHOICES, it.seconds])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{s} s</option>)}
                        </select>
                      </label>
                    </>
                  )}
                  <FramingEditor item={it} format={project.format} background={project.background} branding={project.branding} captionStyle={project.captionStyle} disabled={lock} onChange={(patch) => updateItem(it.id, patch)} />
                  <label style={S.field}>Caption
                    <input type="text" value={it.caption} maxLength={CAPTION_MAX_LENGTH} placeholder="Optional text on this item" aria-label="Caption" style={S.text} onChange={(e) => updateItem(it.id, { caption: e.target.value })} />
                  </label>
                  <PreviewButton k={it.id} preview={preview} onShow={() => void showPreview(it.id, segIndexOf(it.id))} />
                </div>
              )}
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Titles" id="titles" summary={summaries.titles}>
        <TitleEditor label="Opening title" card={project.opening} onChange={(opening) => edit((p) => ({ ...p, opening }))} preview={<PreviewButton k="opening" preview={preview} onShow={() => void showPreview("opening", segIndexOf("opening"))} />} />
        <TitleEditor label="Closing title" card={project.closing} onChange={(closing) => edit((p) => ({ ...p, closing }))} preview={<PreviewButton k="closing" preview={preview} onShow={() => void showPreview("closing", segIndexOf("closing"))} />} />
      </Card>

      <Card title="Captions" id="captions" summary={summaries.captions}>
        <CaptionStyleEditor
          style={project.captionStyle}
          sample={project.items.find((i) => i.caption.trim())?.caption ?? ""}
          format={project.format}
          background={project.background}
          branding={project.branding}
          disabled={lock}
          onChange={(captionStyle) => edit((p) => ({ ...p, captionStyle }))}
        />
      </Card>

      <Card title="Format and Background" id="format" summary={summaries.format}>
        <div style={S.segmented} role="group" aria-label="Output shape">
          {(Object.keys(FORMATS) as OutputFormat[]).map((f) => (
            <button key={f} type="button" aria-pressed={project.format === f} style={project.format === f ? S.segOn : S.segOff} disabled={lock} onClick={() => edit((p) => ({ ...p, format: f }))}>
              {FORMATS[f].label}
            </button>
          ))}
        </div>
        <p style={S.muted}>{FORMATS[project.format].width}×{FORMATS[project.format].height}, 30 fps, H.264. Each item is shown whole (Fit) unless you change its framing under Edit; spare space gets the background.</p>
        {caps && !layout && <p style={S.bad}>This phone cannot encode {FORMATS[project.format].label}. Choose another shape.</p>}
        <BackgroundSelector
          value={normalizeBackground(project.background)}
          photoName={project.backgroundImage?.file.name ?? null}
          disabled={lock}
          busy={bgBusy}
          error={bgError}
          onPick={(background) => { setBgError(null); edit((p) => ({ ...p, background })); }}
          onPhoto={(f) => void pickBackgroundPhoto(f)}
        />
        <label style={S.check}><input type="checkbox" checked={project.branding} onChange={(e) => edit((p) => ({ ...p, branding: e.target.checked }))} /> PáircVision watermark in the corner</label>
      </Card>

      <Card title="Sound" id="sound" summary={summaries.sound}>
        <label style={S.field}>Original video sound {Math.round(a.videoVolume * 100)}%
          <input type="range" min={0} max={100} step={5} value={Math.round(a.videoVolume * 100)} aria-label="Original video sound volume" onChange={(e) => setAudio({ videoVolume: Number(e.target.value) / 100 })} />
        </label>
        <button type="button" style={S.link} disabled={lock} onClick={() => edit((p) => ({ ...p, items: p.items.map((it) => (it.kind === "video" ? { ...it, keepAudio: false } : it)) }))}>Mute all videos</button>
        <div style={S.musicBox}>
          {!music ? (
            <label style={S.addBtnSmall}>
              + Add music from phone
              <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav" hidden disabled={lock} aria-label="Add music" onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; void pickMusic(f); }} />
            </label>
          ) : (
            <>
              <div style={S.itemRow}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={S.itemName}>♪ {music.file.name}</div>
                  <div style={S.mutedInline}>{formatClock(music.duration)} · {formatBytes(music.file.size)}</div>
                </div>
                <button type="button" style={S.icon} aria-label="Remove music" disabled={lock} onClick={() => { stopMusic(); forgetMusicPreview(); setAudio({ music: null }); }}>✕</button>
              </div>
              <label style={S.field}>Start music at {formatClock(music.start)}
                <input type="range" min={0} max={Math.max(0, Math.floor((music.duration - 1) * 2) / 2)} step={0.5} value={music.start} aria-label="Music start" onChange={(e) => setAudio({ music: { ...music, start: Number(e.target.value) } })} />
              </label>
              <label style={S.field}>Music volume {Math.round(a.musicVolume * 100)}%
                <input type="range" min={0} max={100} step={5} value={Math.round(a.musicVolume * 100)} aria-label="Music volume" onChange={(e) => setAudio({ musicVolume: Number(e.target.value) / 100 })} />
              </label>
              <label style={S.check}><input type="checkbox" checked={music.loop} onChange={(e) => setAudio({ music: { ...music, loop: e.target.checked } })} /> Loop if the music is shorter than the montage</label>
              <label style={S.check}><input type="checkbox" checked={a.fadeIn} onChange={(e) => setAudio({ fadeIn: e.target.checked })} /> Fade music in</label>
              <label style={S.check}><input type="checkbox" checked={a.fadeOut} onChange={(e) => setAudio({ fadeOut: e.target.checked })} /> Fade music out</label>
              {musicPreview === "off" ? (
                <button type="button" style={S.secondary} disabled={lock || timeline.seconds < 0.5} onClick={() => void playMusic(music)}>▶ Play preview</button>
              ) : (
                <button type="button" style={S.secondary} onClick={stopMusic}>{musicPreview === "loading" ? "Loading… (tap to stop)" : "■ Stop preview"}</button>
              )}
              {musicPreview === "playing" && <p style={S.muted} role="status">Playing from {formatClock(music.start)} for {formatClock(musicWindow(music, timeline.seconds).playSeconds)}, as it will sound in the MP4 (music only).</p>}
              {musicError && <p style={S.warn}>{musicError}</p>}
              <p style={S.muted}>
                {music.loop || music.duration - music.start >= timeline.seconds
                  ? `Music plays under the whole montage and stops at ${formatClock(timeline.seconds)}.`
                  : `Music ends at ${formatClock(music.duration - music.start)}, before the montage ends. Turn on Loop or start earlier.`}
              </p>
            </>
          )}
        </div>
        {caps && !caps.aacNative && <p style={S.warn}>This browser has no AAC encoder, so the MP4 will have no sound.</p>}
      </Card>

      <div id="create-mp4"><Card title="Create MP4">
        {problems.filter((p) => !(p.field === "items" && project.items.length === 0)).map((p) => <p key={p.field + p.message} style={S.bad}>{p.message}</p>)}
        {layout === "rotated" && <p style={S.muted}>Encoding portrait as rotated landscape frames (plays as portrait).</p>}
        <button type="button" style={{ ...S.primary, ...S.wide, ...(canCreate ? null : S.dim) }} disabled={!canCreate} onClick={() => void create()}>{busy ? "Creating MP4…" : "Create MP4"}</button>
        {busy && progress && (
          <div style={S.progressBox}>
            <div style={S.barOuter}><div style={{ ...S.barInner, width: `${Math.round(progress.fraction * 100)}%` }} /></div>
            <p style={S.progressText} role="status"><strong>{Math.round(progress.fraction * 100)}%</strong> · {PHASE_LABEL[progress.phase]} · {formatSeconds(elapsedMs)}</p>
            <p style={S.muted} data-testid="keep-open">Keep Creation Studio open and your screen awake until it finishes. Switching apps or locking the phone slows or pauses the export.</p>
            {progress.phase === "finalising" || progress.phase === "verifying"
              ? <p style={S.muted} data-testid="no-cancel">Finishing up. This last step takes a few seconds and can't be cancelled.</p>
              : <button type="button" style={S.secondary} onClick={() => abortRef.current?.abort()}>Cancel</button>}
          </div>
        )}
        {error && <p style={S.bad} role="alert">{error}</p>}
        {failedItem && (
          <div data-testid="replace-box">
            <label style={S.addBtn}>
              Replace {failedItem.file.name}
              <input type="file" accept={failedItem.kind === "video" ? "video/*" : "image/*"} hidden disabled={lock} aria-label={`Replace ${failedItem.file.name}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void replaceFile(failedItem.id, f); }} />
            </label>
            <p style={S.muted}>Everything else stays as it is: items, trims, captions, titles, background and sound.</p>
          </div>
        )}
        {replaceNote && <p style={S.muted} role="status">{replaceNote}</p>}
      </Card>
      </div>

      {result && previewUrl && (
        <Card title={allPass ? "Finished MP4 — checked" : "Finished MP4 — check FAILED"}>
          <video src={previewUrl} controls playsInline style={S.video} />
          <p style={S.muted}>{formatBytes(result.blob.size)} · {formatClock(result.timeline.seconds)} · made in {formatSeconds(result.timings.totalMs)}{result.audioIncluded ? "" : " · no sound"}</p>
          <div style={S.row}>
            <button type="button" style={S.primary} onClick={() => downloadClipBlob(result.blob, "video/mp4", "PaircVision-montage")}>Save MP4</button>
            {shareFile && shareSupport(shareFile).ok && <button type="button" style={S.secondary} onClick={() => void share()}>Share</button>}
          </div>
          {shareMessage && <p style={S.muted}>{shareMessage}</p>}
          <details style={{ marginTop: 10 }}>
            <summary style={S.summary}>Checks and sound details</summary>
            <ul style={S.list} data-testid="checks">
              {result.checks.map((c) => <li key={c.name} style={c.pass ? S.good : S.bad}>{c.pass ? "✓" : "✗"} {c.name}: {c.detail}</li>)}
            </ul>
            <ul style={S.list}>{result.audioNotes.map((n) => <li key={n}>{n}</li>)}</ul>
          </details>
        </Card>
      )}

      <details style={S.card}>
        <summary style={S.summary}>Diagnostics and report</summary>
        {capsError && <p style={S.bad}>Could not check the encoder: {capsError}</p>}
        {!caps && !capsError && <p style={S.muted}>Checking…</p>}
        {caps && <ul style={S.list} data-testid="capabilities">{capabilityLines(caps).map((l) => <li key={l}>{l}</li>)}</ul>}
        <div style={S.row}>
          <button type="button" style={S.secondary} onClick={() => void copyReport()}>Copy report</button>
          {copied && <span style={S.mutedInline}>Copied</span>}
        </div>
        <pre style={S.pre}>{reportText(caps, project, result, error, [deviceNote, wakeNote].filter(Boolean).join("; ") || null, limits)}</pre>
      </details>
    </main>
    </BackgroundPictureContext.Provider>
  );
}

/**
 * A card. With `summary` it is collapsible: the body stays mounted while closed
 * (hidden), so collapsing never resets settings, loses media or touches a render.
 */
function Card({ title, children, summary, defaultOpen = false, id, openKey = 0 }: { title: string; children: ReactNode; summary?: string; defaultOpen?: boolean; id?: string; openKey?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { if (openKey > 0) setOpen(true); }, [openKey]);
  if (summary === undefined) {
    return (
      <section style={S.card}>
        <h2 style={S.h2}>{title}</h2>
        {children}
      </section>
    );
  }
  return (
    <section style={S.card} data-testid={id ? `card-${id}` : undefined}>
      <h2 style={{ ...S.h2, margin: 0 }}>
        <button type="button" style={S.cardHead} aria-expanded={open} aria-controls={`card-body-${id}`} onClick={() => setOpen((o) => !o)}>
          <span style={S.cardHeadText}>
            <span>{title}</span>
            <span style={S.cardSummary}>{summary}</span>
          </span>
          <span aria-hidden="true" style={S.chev}>{open ? "▴" : "▾"}</span>
        </button>
      </h2>
      <div id={`card-body-${id}`} hidden={!open} style={open ? { marginTop: 10 } : undefined}>{children}</div>
    </section>
  );
}

/** What a motion chip is called in the interface (full wording for screen readers). */
const motionLabel = (m: PhotoMotion) => PHOTO_MOTIONS.find((x) => x.value === m)?.label ?? m;

/** Photo Motion: one choice for all photographs (Apply), or per photo under Edit. Reset returns every photo to a still. */
function PhotoMotionPanel({ choice, intensity, disabled, project, onChoice, onIntensity, onApply }: {
  choice: PhotoMotion; intensity: MotionIntensity; disabled: boolean; project: MontageProject;
  onChoice: (m: PhotoMotion) => void; onIntensity: (i: MotionIntensity) => void; onApply: (m: PhotoMotion, i: MotionIntensity) => void;
}) {
  const photos = project.items.filter((i): i is Extract<MediaItem, { kind: "image" }> => i.kind === "image");
  const moving = photos.filter((i) => motionOf(i) !== "none").length;
  const fun = FUN_MOTIONS.includes(choice);
  const chip = (m: PhotoMotion) => (
    <button key={m} type="button" aria-pressed={choice === m} disabled={disabled} style={{ minHeight: 44, ...(choice === m ? S.pillOn : S.pill) }} onClick={() => onChoice(m)}>{motionLabel(m)}</button>
  );
  const first = photos[0] ?? null;
  return (
    <div style={S.photoBox} role="group" aria-label="Photo motion" id="photo-motion">
      <span style={S.fieldLabel}>Photo motion</span>
      <span style={S.mutedInline}>Camera moves</span>
      <div style={S.photoRow}>{CAMERA_MOTIONS.map(chip)}</div>
      <span style={S.mutedInline}>Fun effects</span>
      <div style={S.photoRow}>{FUN_MOTIONS.map(chip)}</div>
      <div style={S.photoRow} role="group" aria-label="Fun effect strength">
        {MOTION_INTENSITIES.map((m) => (
          <button key={m.value} type="button" aria-pressed={fun && intensity === m.value} disabled={disabled || !fun} style={{ minHeight: 44, ...(fun && intensity === m.value ? S.pillOn : S.pill), ...(fun ? null : S.dim) }} onClick={() => onIntensity(m.value)}>{m.label}</button>
        ))}
      </div>
      <MotionPreview
        label={`Preview ${motionLabel(choice)}`}
        file={first?.file ?? null}
        geometry={first ?? { width: SAMPLE_W, height: SAMPLE_H, crop: NO_CROP, framing: FIT }}
        caption={first?.caption ?? ""}
        motion={choice}
        intensity={intensity}
        seconds={first?.seconds ?? 3}
        seedId={first?.id ?? "sample"}
        project={project}
      />
      <p style={S.mutedInline} data-testid="motion-summary">
        {photos.length === 0 ? "Add photos to give them movement. The preview shows a sample picture." : `${moving} of ${photos.length} photo${photos.length === 1 ? "" : "s"} moving. Captions stay still. Pans work best with Fill framing. Videos are not changed.`}
      </p>
      <div style={S.photoRow}>
        <button type="button" style={{ ...S.secondary, ...(photos.length === 0 || disabled ? S.dim : null) }} disabled={photos.length === 0 || disabled} onClick={() => onApply(choice, intensity)}>Apply motion to all photos ({photos.length})</button>
        <button type="button" style={{ ...S.secondary, ...(moving === 0 || disabled ? S.dim : null) }} disabled={moving === 0 || disabled} onClick={() => onApply("none", "normal")}>Reset to still</button>
      </div>
    </div>
  );
}

const SAMPLE_W = 800;
const SAMPLE_H = 600;
/** A cheerful stand-in picture for previewing an effect before any photo is added. */
function samplePicture(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = SAMPLE_W; c.height = SAMPLE_H;
  const g = c.getContext("2d");
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, SAMPLE_W, SAMPLE_H);
  grad.addColorStop(0, "#38bdf8"); grad.addColorStop(1, "#a3e635");
  g.fillStyle = grad; g.fillRect(0, 0, SAMPLE_W, SAMPLE_H);
  g.fillStyle = "#fde047"; g.beginPath(); g.arc(400, 300, 190, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#1e293b";
  g.beginPath(); g.arc(335, 255, 22, 0, Math.PI * 2); g.arc(465, 255, 22, 0, Math.PI * 2); g.fill();
  g.lineWidth = 16; g.lineCap = "round"; g.strokeStyle = "#1e293b";
  g.beginPath(); g.arc(400, 320, 100, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  return c;
}

/** Loops a photograph's motion on a small canvas with the same calculations the MP4 export uses (no encoding). */
function MotionPreview({ label, file, geometry, caption, motion, intensity, seconds, seedId, project }: {
  label: string; file: Blob | null; geometry: Pick<Extract<MediaItem, { kind: "image" }>, "width" | "height" | "crop" | "framing">; caption: string;
  motion: PhotoMotion; intensity: MotionIntensity; seconds: number; seedId: string; project: MontageProject;
}) {
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const bgPic = useContext(BackgroundPictureContext);
  const { width: W, height: H } = FORMATS[project.format];
  const k = 0.25;
  useEffect(() => {
    if (!playing) return;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d") ?? null;
    if (!canvas || !ctx || typeof createImageBitmap !== "function") return;
    let live = true;
    let raf = 0;
    let bmp: ImageBitmap | null = null;
    const seed = seedOf(seedId);
    // Previews play the photograph as if it were shown for `loopSeconds`, so effects run at the pace they will in the MP4.
    const loopSeconds = Math.max(1.5, Math.min(4, seconds));
    const pose = { ...NO_MOTION };
    const opts = { seconds: loopSeconds, intensity };
    const source: Promise<ImageBitmap> = file ? createImageBitmap(file, { imageOrientation: "from-image" }) : createImageBitmap(samplePicture() as HTMLCanvasElement);
    void source.then((b) => {
      if (!live) { b.close(); return; }
      bmp = b;
      // Same as the export: rotating effects move a framed layer made once from the photograph.
      const layer: PhotoLayer | null = usesPhotoLayer(motion)
        ? buildPhotoLayer((w, h) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); return { canvas: c, ctx: c.getContext("2d") as CanvasRenderingContext2D }; }, b, b.width, b.height, geometry, W, H)
        : null;
      const t0 = performance.now();
      const frame = (now: number) => {
        if (!live) return;
        const t = (((now - t0) / 1000) % loopSeconds) / loopSeconds;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.clip();
        drawBackground(ctx, W, H, project.background, bgPic);
        const state = motionAt(motion, t, seed, opts, pose);
        if (layer) drawMovedLayer(ctx, layer, W, H, state);
        else drawMovedItem(ctx, b, b.width, b.height, geometry, W, H, state);
        ctx.restore();
        if (project.branding) drawWatermark(ctx, W, H);
        drawCaption(ctx, caption, W, H, project.captionStyle);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }, () => setPlaying(false));
    return () => { live = false; cancelAnimationFrame(raf); bmp?.close(); };
  }, [playing, file, geometry, caption, motion, intensity, seconds, seedId, project, bgPic, W, H]);
  return (
    <div>
      <button type="button" style={S.secondary} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>{playing ? "Stop preview" : label}</button>
      {playing && <canvas ref={ref} width={Math.round(W * k)} height={Math.round(H * k)} style={{ display: "block", margin: "8px auto", maxWidth: "100%", borderRadius: 8, background: "#000" }} data-testid="motion-preview" aria-label="Motion preview" />}
    </div>
  );
}

/** Photo Duration: presets + custom, "Apply to all photos (N)", with the resulting total shown first. */
function PhotoDuration({ seconds, custom, customText, disabled, project, limit, onPreset, onCustom, onCustomText, onApply }: {
  seconds: number; custom: boolean; customText: string; disabled: boolean; project: MontageProject; limit: number;
  onPreset: (n: number) => void; onCustom: () => void; onCustomText: (t: string) => void; onApply: (n: number) => void;
}) {
  const valid = !custom || parsePhotoSeconds(customText) !== null;
  const { photos, totalAfter } = photoDurationPreview(project, seconds);
  const over = totalAfter > limit + 1e-6;
  const isPreset = (n: number) => !custom && seconds === n;
  return (
    <div style={S.photoBox} role="group" aria-label="Photo duration" id="photo-duration">
      <span style={S.fieldLabel}>Photo duration</span>
      <div style={S.photoRow}>
        {PHOTO_PRESET_SECONDS.map((n) => (
          <button key={n} type="button" aria-pressed={isPreset(n)} disabled={disabled} style={{ minHeight: 44, ...(isPreset(n) ? S.pillOn : S.pill) }} onClick={() => onPreset(n)}>{n} s</button>
        ))}
        <button type="button" aria-pressed={custom} disabled={disabled} style={{ minHeight: 44, ...(custom ? S.pillOn : S.pill) }} onClick={onCustom}>Custom duration</button>
      </div>
      {custom && (
        <label style={S.field}>Seconds ({MIN_IMAGE_SECONDS}–{MAX_IMAGE_SECONDS})
          <input type="text" inputMode="decimal" aria-label="Custom photo duration" value={customText} disabled={disabled} style={S.text} onChange={(e) => onCustomText(e.target.value)} />
        </label>
      )}
      {!valid && <p style={S.bad} role="alert">Enter {MIN_IMAGE_SECONDS} to {MAX_IMAGE_SECONDS} seconds.</p>}
      {photos > 0 && valid && (
        <p style={over ? S.bad : S.mutedInline} data-testid="photo-total">
          {over
            ? `With ${seconds} s each the project would be ${formatClock(totalAfter)}, ${formatClock(totalAfter - limit)} over the ${formatClock(limit)} limit. You can still apply it; export stays off until the project is ${formatClock(limit)} or less.`
            : `With ${seconds} s each the project would be ${formatClock(totalAfter)} (${formatClock(limit - totalAfter)} left).`}
        </p>
      )}
      <button type="button" style={{ ...S.secondary, ...(photos === 0 || !valid || disabled ? S.dim : null) }} disabled={photos === 0 || !valid || disabled} onClick={() => onApply(seconds)}>
        Apply to all photos ({photos})
      </button>
    </div>
  );
}

function backgroundName(bg: Background): string {
  const b = normalizeBackground(bg);
  if (b === "image") return "Photo";
  if (b.startsWith("custom:")) return "Custom colour";
  if (b.startsWith("gradient:")) return GRADIENT_BACKGROUNDS.find((g) => `gradient:${g.id}` === b)?.label ?? "Gradient";
  if (b.startsWith("scene:")) return SCENE_BACKGROUNDS.find((g) => `scene:${g.id}` === b)?.label ?? "Scene";
  return SOLID_BACKGROUNDS.find((x) => x.id === b)?.label ?? "PáircVision navy";
}

const NAVY_CHIP = "linear-gradient(#0b1428, #050a16)";
const SCENE_CHIPS: Record<string, string> = {
  christmas: "linear-gradient(#0a3d1f, #06210f)",
  halloween: "linear-gradient(#2a1240, #4a1d0a)",
  celebration: "linear-gradient(#3b1670, #6d1f6b)",
};

/** Solid colours, gradients, seasonal scenes, or a photo from the gallery. */
function BackgroundSelector({ value, photoName, disabled, busy, error, onPick, onPhoto }: {
  value: Background; photoName: string | null; disabled: boolean; busy: boolean; error: string | null;
  onPick: (b: Background) => void; onPhoto: (f: File | null) => void;
}) {
  const custom = value.startsWith("custom:") ? value.slice(7) : null;
  const chip = (b: Background, label: string, background: string) => (
    <button key={b} type="button" aria-label={`Background ${label}`} aria-pressed={value === b} disabled={disabled}
      style={{ ...S.swatch, background, ...(value === b ? S.swatchOn : null) }} onClick={() => onPick(b)} />
  );
  return (
    <div style={S.field} role="group" aria-label="Background">
      <span style={S.fieldLabel}>Background: {backgroundName(value)}</span>
      <div style={S.swatchRow}>
        {SOLID_BACKGROUNDS.map((s) => chip(s.id, s.label, s.hex ?? NAVY_CHIP))}
        <label style={{ ...S.swatch, ...S.swatchCustom, ...(custom ? S.swatchOn : null), background: custom ?? undefined }}>
          <span aria-hidden="true">＋</span>
          <input type="color" aria-label="Background custom colour" value={custom ?? "#336699"} disabled={disabled} style={S.colourInput}
            onChange={(e) => { const hex = normalizeHex(e.target.value); if (hex) onPick(`custom:${hex}`); }} />
        </label>
      </div>
      <span style={S.mutedInline}>Gradients</span>
      <div style={S.swatchRow}>
        {GRADIENT_BACKGROUNDS.map((g) => chip(`gradient:${g.id}`, g.label, `linear-gradient(135deg, ${g.stops.join(", ")})`))}
      </div>
      <span style={S.mutedInline}>Seasonal</span>
      <div style={S.swatchRow}>
        {SCENE_BACKGROUNDS.map((c) => (
          <button key={c.id} type="button" aria-label={`Background ${c.label}`} aria-pressed={value === `scene:${c.id}`} disabled={disabled}
            style={{ ...S.sceneChip, background: SCENE_CHIPS[c.id], ...(value === `scene:${c.id}` ? S.swatchOn : null) }} onClick={() => onPick(`scene:${c.id}`)}>{c.label}</button>
        ))}
      </div>
      <div style={S.swatchRow}>
        <label style={{ ...S.secondary, ...(disabled || busy ? S.dim : null), cursor: "pointer", minHeight: 44, display: "inline-flex", alignItems: "center" }}>
          {busy ? "Reading photo…" : "Choose background photo"}
          <input type="file" accept="image/*" hidden disabled={disabled || busy} aria-label="Background photo" onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; onPhoto(f); }} />
        </label>
        {value === "image" && photoName && <span style={S.mutedInline}>{photoName}</span>}
      </div>
      {error && <p style={S.bad} role="alert">{error}</p>}
    </div>
  );
}

function PreviewButton({ k, preview, onShow }: { k: string; preview: { key: string; url: string | null; busy: boolean } | null; onShow: () => void }) {
  const mine = preview?.key === k ? preview : null;
  return (
    <div>
      <button type="button" style={S.link} onClick={onShow} disabled={mine?.busy}>{mine?.busy ? "Drawing…" : "Preview frame"}</button>
      {mine?.url && <img src={mine.url} alt="Frame preview" style={S.framePreview} />}
    </div>
  );
}

function VideoTrim({ item, onChange }: { item: VideoItem; onChange: (patch: Partial<VideoItem>) => void }) {
  const length = item.sourceEnd - item.sourceStart;
  const start = item.trimStart - item.sourceStart;
  const end = item.trimEnd - item.sourceStart;
  const round = (v: number) => Math.round(v * 10) / 10;
  return (
    <>
      <label style={S.field}>Start {formatClock(start)}
        <input type="range" min={0} max={round(length)} step={0.1} value={round(start)} aria-label="Trim start"
          onChange={(e) => { const s = Math.min(Number(e.target.value), end - MIN_VIDEO_SECONDS); onChange({ trimStart: item.sourceStart + Math.max(0, s) }); }} />
      </label>
      <label style={S.field}>End {formatClock(end)}
        <input type="range" min={0} max={round(length)} step={0.1} value={round(end)} aria-label="Trim end"
          onChange={(e) => { const v = Math.max(Number(e.target.value), start + MIN_VIDEO_SECONDS); onChange({ trimEnd: item.sourceStart + Math.min(length, v) }); }} />
      </label>
      <p style={S.mutedInline}>Using {formatClock(end - start)} of {formatClock(length)}</p>
      {item.hasAudio ? (
        <label style={S.check}><input type="checkbox" checked={item.keepAudio} onChange={(e) => onChange({ keepAudio: e.target.checked })} /> Keep this video's sound</label>
      ) : <p style={S.mutedInline}>This video has no sound.</p>}
    </>
  );
}

function frameNote(it: MediaItem): string {
  const f = it.framing;
  const mode = f.mode === "custom" ? ` custom ${Math.round(f.zoom * 100)}% at ${f.x.toFixed(2)},${f.y.toFixed(2)}` : f.mode === "fill" ? " fill" : "";
  const c = it.crop;
  return `${mode}${hasCrop(c) ? ` cropped T${Math.round(c.top * 100)} B${Math.round(c.bottom * 100)} L${Math.round(c.left * 100)} R${Math.round(c.right * 100)}%` : ""}`;
}

const FRAME_MODES: { mode: FrameMode; label: string }[] = [
  { mode: "fit", label: "Fit" },
  { mode: "fill", label: "Fill" },
  { mode: "custom", label: "Custom" },
];

/**
 * Fit / Fill / Custom framing with a live preview in the output shape. Uses the same placeItem() geometry as the
 * renderer, so the MP4 matches. One finger drags, two fingers pinch; either switches the item to Custom.
 */
function FramingEditor({ item, format, background, branding, captionStyle, disabled, onChange }: {
  item: MediaItem;
  format: OutputFormat;
  background: Background;
  branding: boolean;
  captionStyle: CaptionStyle;
  disabled: boolean;
  onChange: (patch: { framing?: Framing; crop?: Crop }) => void;
}) {
  const { width: W, height: H } = FORMATS[format];
  const { src, dest } = placeItem(item, W, H);
  const resolved = resolveFraming(item.framing, src.width, src.height, W, H);
  const zMax = maxZoom(src.width, src.height, W, H);
  const [url, setUrl] = useState<string | null>(null);
  const [resets, setResets] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trimMid = item.kind === "video" ? item.trimStart + (item.trimEnd - item.trimStart) / 2 : null;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const latest = useRef(item.framing);
  latest.current = item.framing;

  useEffect(() => {
    const u = URL.createObjectURL(item.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [item.file]);

  // The first seek happens on metadata load; later trim changes re-seek so the preview never shows cut footage.
  useEffect(() => {
    const v = videoRef.current;
    if (v && trimMid !== null && v.readyState >= 1) v.currentTime = trimMid;
  }, [trimMid]);

  const setFraming = (framing: Framing) => {
    latest.current = framing;
    onChange({ framing });
  };
  const pickMode = (mode: FrameMode) => {
    if (mode === "custom") setFraming({ ...resolved, mode: "custom" });
    else setFraming({ ...FIT, mode });
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pts = pointers.current;
    const prev = pts.get(e.pointerId);
    const box = boxRef.current;
    if (!prev || !box || disabled) return;
    const rect = box.getBoundingClientRect();
    const k = W / Math.max(1, rect.width || W);
    const before = [...pts.values()];
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = [...pts.values()];
    let f = resolveFraming(latest.current, src.width, src.height, W, H);
    f = { ...f, mode: "custom" };
    if (after.length >= 2) {
      const dist = (p: { x: number; y: number }[]) => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      const ratio = dist(before) > 0 ? dist(after) / dist(before) : 1;
      const mid = (p: { x: number; y: number }[]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
      const m0 = mid(before), m1 = mid(after);
      f = zoomFramingAt(f, ratio, (m0.x - rect.left) * k, (m0.y - rect.top) * k, (m1.x - m0.x) * k, (m1.y - m0.y) * k, src.width, src.height, W, H);
    } else {
      f = panFraming(f, (e.clientX - prev.x) * k, (e.clientY - prev.y) * k, src.width, src.height, W, H);
    }
    setFraming(f);
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
  };

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const mediaStyle: CSSProperties = {
    position: "absolute",
    left: pct(-src.x, src.width),
    top: pct(-src.y, src.height),
    width: pct(item.width, src.width),
    height: pct(item.height, src.height),
    maxWidth: "none",
    objectFit: "fill",
    pointerEvents: "none",
    userSelect: "none",
  };
  return (
    <div style={S.framing}>
      <div style={S.fieldLabel}>Framing</div>
      <div style={S.segmented} role="group" aria-label="Framing">
        {FRAME_MODES.map(({ mode, label }) => (
          <button key={mode} type="button" aria-pressed={item.framing.mode === mode} style={item.framing.mode === mode ? S.segOn : S.segOff} disabled={disabled} onClick={() => pickMode(mode)}>{label}</button>
        ))}
      </div>
      <div
        ref={boxRef}
        data-testid="framing-preview"
        aria-label="Framing preview: drag to move, pinch to zoom"
        style={{ ...S.frameBox, aspectRatio: `${W} / ${H}`, maxWidth: W >= H ? "100%" : `${Math.round((260 * W) / H)}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <CanvasLayer W={W} H={H} background={background} branding={false} caption="" captionStyle={captionStyle} style={S.overlay} />
        <div data-testid="framing-media" style={{ position: "absolute", overflow: "hidden", left: pct(dest.x, W), top: pct(dest.y, H), width: pct(dest.width, W), height: pct(dest.height, H) }}>
          {url && (item.kind === "video"
            ? <video ref={videoRef} data-testid="framing-video" src={url} muted playsInline preload="auto" style={mediaStyle} onLoadedMetadata={(e) => { e.currentTarget.currentTime = item.trimStart + (item.trimEnd - item.trimStart) / 2; }} />
            : <img src={url} alt="" draggable={false} style={mediaStyle} />)}
        </div>
        <CanvasLayer W={W} H={H} background={null} branding={branding} caption={item.caption} captionStyle={captionStyle} style={S.overlay} />
      </div>
      {item.framing.mode === "custom" && (
        <label style={S.field}>Zoom {Math.round(resolved.zoom * 100)}%
          <input type="range" min={100} max={Math.round(zMax * 100)} step={5} value={Math.round(resolved.zoom * 100)} aria-label="Zoom" disabled={disabled}
            onChange={(e) => setFraming(zoomFramingAt(resolved, Number(e.target.value) / 100 / resolved.zoom, W / 2, H / 2, 0, 0, src.width, src.height, W, H))} />
        </label>
      )}
      <p style={S.muted}>Drag to move, pinch to zoom. Watermark and captions stay fixed to the video frame.</p>
      <CropEditor key={resets} crop={item.crop} onChange={(crop) => onChange({ crop })} />
      <button type="button" style={S.link} disabled={disabled || (item.framing.mode === "fit" && !hasCrop(item.crop))} onClick={() => { setResets((n) => n + 1); onChange({ framing: FIT, crop: NO_CROP }); }}>Reset framing</button>
    </div>
  );
}

/**
 * Draws the watermark and caption with the renderer's own drawing code at the output size (scaled down), so the
 * on-screen preview shows exactly what goes into the MP4.
 */
function CanvasLayer({ W, H, background, branding, caption, captionStyle, style, label }: {
  W: number;
  H: number;
  background: Background | null;
  branding: boolean;
  caption: string;
  captionStyle: CaptionStyle;
  style: CSSProperties;
  label?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const bgPic = useContext(BackgroundPictureContext);
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    let live = true;
    void loadCoverFonts().then(() => live && setFontsReady(true), () => undefined);
    return () => { live = false; };
  }, []);
  const k = 720 / Math.max(W, H);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d") ?? null;
    if (!canvas || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (background) drawBackground(ctx, W, H, background, bgPic);
    if (branding) drawWatermark(ctx, W, H);
    drawCaption(ctx, caption, W, H, captionStyle);
  }, [W, H, k, background, branding, caption, captionStyle, fontsReady, bgPic]);
  return <canvas ref={ref} width={Math.round(W * k)} height={Math.round(H * k)} style={style} role={label ? "img" : undefined} aria-label={label} data-testid={label ? "caption-preview" : undefined} />;
}

const CAPTION_PRESETS: { value: CaptionPreset; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "bold", label: "Sports Bold" },
  { value: "banner", label: "Analysis Banner" },
  { value: "signature", label: "PáircVision Signature" },
];
const CAPTION_SIZES: { value: CaptionSize; label: string }[] = [{ value: "small", label: "Small" }, { value: "medium", label: "Medium" }, { value: "large", label: "Large" }];
const CAPTION_POSITIONS: { value: CaptionPosition; label: string }[] = [{ value: "top", label: "Top" }, { value: "middle", label: "Middle" }, { value: "bottom", label: "Bottom" }];
const CAPTION_COLOURS: { value: CaptionColour; label: string }[] = [{ value: "white", label: "White" }, { value: "green", label: "Green" }, { value: "whiteGreen", label: "White & Green" }, { value: "custom", label: "Custom" }];

function Choice<T extends string>({ label, options, value, disabled, onPick, grid }: { label: string; options: { value: T; label: string }[]; value: T; disabled: boolean; onPick: (v: T) => void; grid?: boolean }) {
  return (
    <div style={S.field}>
      <span style={S.fieldLabel}>{label}</span>
      <div style={grid ? S.choiceGrid : S.segmented} role="group" aria-label={`Caption ${label.toLowerCase()}`}>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} style={value === o.value ? S.segOn : S.segOff} disabled={disabled} onClick={() => onPick(o.value)}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

function CaptionStyleEditor({ style, sample, format, background, branding, disabled, onChange }: {
  style: CaptionStyle;
  sample: string;
  format: OutputFormat;
  background: Background;
  branding: boolean;
  disabled: boolean;
  onChange: (s: CaptionStyle) => void;
}) {
  const { width: W, height: H } = FORMATS[format];
  const set = (patch: Partial<CaptionStyle>) => onChange({ ...style, ...patch });
  return (
    <div style={S.editorFlat}>
      <p style={S.muted}>One style for every caption. Type each caption under Edit on the item.</p>
      <Choice label="Style" options={CAPTION_PRESETS} value={style.preset} disabled={disabled} onPick={(preset) => set({ preset })} grid />
      <Choice label="Size" options={CAPTION_SIZES} value={style.size} disabled={disabled} onPick={(size) => set({ size })} />
      <Choice label="Position" options={CAPTION_POSITIONS} value={style.position} disabled={disabled} onPick={(position) => set({ position })} />
      <Choice label="Colour" options={CAPTION_COLOURS} value={style.colour} disabled={disabled} onPick={(colour) => set({ colour, ...(colour === "custom" && !normalizeHex(style.customColour) ? { customColour: "#facc15" } : null) })} />
      {style.colour === "custom" && (
        <ColourPicker label="Caption colour" value={normalizeHex(style.customColour)} disabled={disabled} onPick={(customColour) => set({ colour: "custom", customColour })} />
      )}
      <CanvasLayer W={W} H={H} background={background} branding={branding} caption={sample || "Kickout plan: win the break"} captionStyle={style} label="Caption preview"
        style={{ ...S.captionPreview, aspectRatio: `${W} / ${H}`, maxWidth: W >= H ? "100%" : `${Math.round((300 * W) / H)}px` }} />
      <p style={S.mutedInline}>{sample ? "Showing your first caption, as drawn in the MP4." : "Sample text, as drawn in the MP4."}</p>
    </div>
  );
}

function CropEditor({ crop, onChange }: { crop: Crop; onChange: (c: Crop) => void }) {
  const [open, setOpen] = useState(hasCrop(crop));
  const side = (key: keyof Crop, label: string) => (
    <label style={S.field} key={key}>{label} {Math.round(crop[key] * 100)}%
      <input type="range" min={0} max={Math.round(MAX_CROP * 100)} step={1} value={Math.round(crop[key] * 100)} aria-label={`Crop ${label.toLowerCase()}`}
        onChange={(e) => onChange(clampCrop({ ...crop, [key]: Number(e.target.value) / 100 }))} />
    </label>
  );
  return (
    <div>
      <label style={S.check}><input type="checkbox" checked={open} onChange={(e) => { setOpen(e.target.checked); if (!e.target.checked) onChange(NO_CROP); }} /> Crop edges (remove bars or margins)</label>
      {open && <div style={S.cropGrid}>{side("top", "Top")}{side("bottom", "Bottom")}{side("left", "Left")}{side("right", "Right")}</div>}
    </div>
  );
}

function TitleEditor({ label, card, onChange, preview }: { label: string; card: TitleCard; onChange: (c: TitleCard) => void; preview: ReactNode }) {
  return (
    <div style={S.titleBox}>
      <label style={S.check}><input type="checkbox" checked={card.enabled} onChange={(e) => onChange({ ...card, enabled: e.target.checked })} /> {label}</label>
      {card.enabled && (
        <>
          <input type="text" value={card.text} maxLength={60} placeholder="Title" aria-label={`${label} text`} style={S.text} onChange={(e) => onChange({ ...card, text: e.target.value })} />
          <input type="text" value={card.subtitle} maxLength={80} placeholder="Second line (optional)" aria-label={`${label} second line`} style={S.text} onChange={(e) => onChange({ ...card, subtitle: e.target.value })} />
          <label style={S.field}>Show for
            <select value={card.seconds} aria-label={`${label} duration`} style={S.select} onChange={(e) => onChange({ ...card, seconds: Number(e.target.value) })}>
              {TITLE_SECONDS_CHOICES.map((s) => <option key={s} value={s}>{s} s</option>)}
            </select>
          </label>
          <div style={S.field} role="group" aria-label={`${label} style`}>
            <span style={S.fieldLabel}>Style</span>
            <div style={S.photoRow}>
              {TITLE_STYLES.map((t) => {
                const on = (card.style ?? "classic") === t.value;
                return <button key={t.value} type="button" aria-pressed={on} style={{ minHeight: 44, ...(on ? S.pillOn : S.pill) }} onClick={() => onChange({ ...card, style: t.value })}>{t.label}</button>;
              })}
            </div>
          </div>
          <label style={S.check}><input type="checkbox" checked={card.underline !== false} onChange={(e) => onChange({ ...card, underline: e.target.checked })} /> {`Decorative underline`}<span style={S.mutedInline}> ({label.toLowerCase()})</span></label>
          <ColourPicker label={`${label} colour`} value={normalizeHex(card.colour)} allowDefault disabled={false} onPick={(colour) => onChange({ ...card, colour: colour ?? undefined })} />
          {preview}
        </>
      )}
    </div>
  );
}

/** Preset swatches plus a custom picker. `value` null = the built-in colour (titles only). */
function ColourPicker({ label, value, onPick, disabled, allowDefault }: { label: string; value: string | null; onPick: (hex: string | null) => void; disabled: boolean; allowDefault?: boolean }) {
  const isPreset = value !== null && TEXT_COLOUR_PRESETS.some((c) => c.hex === value);
  return (
    <div style={S.field} role="group" aria-label={label}>
      <span style={S.fieldLabel}>Text colour</span>
      <div style={S.swatchRow}>
        {allowDefault && (
          <button type="button" style={{ ...S.swatchText, ...(value === null ? S.swatchTextOn : null) }} aria-pressed={value === null} disabled={disabled} onClick={() => onPick(null)}>Default</button>
        )}
        {TEXT_COLOUR_PRESETS.map((c) => (
          <button key={c.hex} type="button" aria-label={`${label} ${c.name}`} aria-pressed={value === c.hex} disabled={disabled}
            style={{ ...S.swatch, background: c.hex, ...(value === c.hex ? S.swatchOn : null) }} onClick={() => onPick(c.hex)} />
        ))}
        <label style={{ ...S.swatch, ...S.swatchCustom, ...(value !== null && !isPreset ? S.swatchOn : null), background: value !== null && !isPreset ? value : undefined }}>
          <span aria-hidden="true">＋</span>
          <input type="color" aria-label={`${label} custom`} value={value ?? "#ffffff"} disabled={disabled} style={S.colourInput} onChange={(e) => onPick(normalizeHex(e.target.value))} />
        </label>
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  page: { minHeight: "100vh", background: "#06150F", color: "#e2e8f0", padding: "16px 14px 64px", fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "0 auto", accentColor: "#7CFF72" },
  back: { color: "#94a3b8", textDecoration: "none", fontSize: 14 },
  h1: { fontSize: 22, margin: "10px 0 4px" },
  h2: { fontSize: 16, margin: "0 0 8px" },
  muted: { color: "#94a3b8", fontSize: 13, margin: "6px 0" },
  mutedInline: { color: "#94a3b8", fontSize: 12 },
  warn: { color: "#fbbf24", fontSize: 13, margin: "6px 0" },
  bad: { color: "#ef4444", fontSize: 13, margin: "6px 0" },
  badText: { color: "#ef4444" },
  good: { color: "#7CFF72" },
  jump: { float: "right", color: "#7CFF72", fontSize: 13, fontWeight: 600, textDecoration: "none", minHeight: 24 },
  sticky: { position: "sticky", top: 0, zIndex: 2, background: "#06150F", padding: "8px 0", borderBottom: "1px solid #173D28", fontWeight: 700, fontSize: 15 },
  cardHead: { width: "100%", minHeight: 48, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", fontSize: 16, fontWeight: 700, textAlign: "left", cursor: "pointer" },
  cardHeadText: { display: "flex", flexDirection: "column", gap: 2 },
  cardSummary: { fontSize: 13, fontWeight: 400, color: "#8FA099" },
  chev: { color: "#7CFF72", fontSize: 18 },
  swatchRow: { display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" },
  swatch: { width: 44, height: 44, borderRadius: "50%", border: "2px solid #173D28", padding: 0, cursor: "pointer" },
  swatchOn: { border: "3px solid #7CFF72", boxShadow: "0 0 0 2px #06150F inset" },
  swatchCustom: { position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#10291B", color: "#7CFF72", fontSize: 20, overflow: "hidden" },
  colourInput: { position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer" },
  swatchText: { minHeight: 44, borderRadius: 22, padding: "0 14px", border: "2px solid #173D28", background: "#10291B", color: "#e2e8f0", fontSize: 14 },
  swatchTextOn: { border: "3px solid #7CFF72" },
  photoBox: { display: "flex", flexDirection: "column", gap: 8, margin: "10px 0", padding: 10, border: "1px solid #173D28", borderRadius: 10 },
  photoRow: { display: "flex", flexWrap: "wrap", gap: 8 },
  sceneChip: { minHeight: 44, minWidth: 96, padding: "0 12px", borderRadius: 22, border: "2px solid #173D28", color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" },
  card: { background: "#10291B", border: "1px solid #173D28", borderRadius: 12, padding: 14, marginTop: 14 },
  list: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, wordBreak: "break-word" },
  addBtn: { display: "block", textAlign: "center", background: "#7CFF72", color: "#03100B", borderRadius: 10, padding: "14px 18px", fontSize: 16, fontWeight: 700, cursor: "pointer" },
  addBtnSmall: { display: "block", textAlign: "center", background: "#173D28", color: "#e2e8f0", borderRadius: 10, padding: "12px 16px", fontSize: 15, cursor: "pointer" },
  items: { listStyle: "none", margin: "10px 0 0", padding: 0 },
  item: { borderTop: "1px solid #173D28", padding: "10px 0" },
  itemRow: { display: "flex", gap: 10, alignItems: "center" },
  itemName: { fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  itemBtns: { display: "flex", gap: 6 },
  thumbBox: { position: "relative", width: 60, height: 60, borderRadius: 8, background: "#03100B", border: "1px solid #173D28", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 },
  thumb: { width: "100%", height: "100%", objectFit: "cover" },
  badge: { position: "absolute", left: 3, bottom: 3, background: "rgba(5,10,22,0.8)", color: "#e2e8f0", fontSize: 9, fontWeight: 700, borderRadius: 4, padding: "1px 4px" },
  pill: { alignSelf: "flex-start", background: "none", border: "1px solid #7CFF72", color: "#7CFF72", borderRadius: 999, fontSize: 14, fontWeight: 600, padding: "6px 16px", marginTop: 8 },
  pillOn: { alignSelf: "flex-start", background: "#7CFF72", border: "1px solid #7CFF72", color: "#03100B", borderRadius: 999, fontSize: 14, fontWeight: 600, padding: "6px 16px", marginTop: 8 },
  select: { background: "#03100B", color: "#e2e8f0", border: "1px solid #173D28", borderRadius: 8, padding: "10px", fontSize: 15 },
  overlay: { position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" },
  captionPreview: { display: "block", width: "100%", margin: "4px auto 0", borderRadius: 6, border: "1px solid #173D28" },
  choiceGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 },
  editorFlat: { display: "flex", flexDirection: "column", gap: 10 },
  wide: { width: "100%" },
  dim: { opacity: 0.5 },
  progressBox: { marginTop: 12, background: "#06150F", borderRadius: 10, padding: 12 },
  progressText: { color: "#e2e8f0", fontSize: 14, margin: "8px 0 4px" },
  icon: { width: 44, height: 44, borderRadius: 8, border: 0, background: "#173D28", color: "#e2e8f0", fontSize: 18 },
  link: { background: "none", border: 0, color: "#7CFF72", fontSize: 14, padding: "8px 0", textAlign: "left" },
  editor: { background: "#06150F", borderRadius: 8, padding: 12, marginTop: 8, display: "flex", flexDirection: "column", gap: 10 },
  field: { display: "flex", flexDirection: "column", gap: 4, fontSize: 13 },
  check: { display: "flex", gap: 8, alignItems: "center", fontSize: 14, padding: "6px 0" },
  text: { background: "#03100B", color: "#e2e8f0", border: "1px solid #173D28", borderRadius: 8, padding: "10px", fontSize: 15, marginTop: 4 },
  framing: { display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid #173D28", paddingTop: 8 },
  fieldLabel: { fontSize: 13, fontWeight: 600 },
  frameBox: { position: "relative", width: "100%", margin: "0 auto", overflow: "hidden", borderRadius: 6, border: "1px solid #173D28", touchAction: "none", containerType: "inline-size", cursor: "grab" },
  cropGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 },
  titleBox: { display: "flex", flexDirection: "column", gap: 6, padding: "6px 0", borderTop: "1px solid #173D28" },
  framePreview: { display: "block", maxWidth: "100%", maxHeight: 360, borderRadius: 6, border: "1px solid #173D28" },
  musicBox: { marginTop: 10, display: "flex", flexDirection: "column", gap: 6 },
  segmented: { display: "flex", gap: 6, flexWrap: "wrap" },
  segOn: { flex: 1, background: "#7CFF72", color: "#03100B", border: 0, borderRadius: 8, padding: "10px 8px", fontSize: 14, fontWeight: 700 },
  segOff: { flex: 1, background: "#173D28", color: "#e2e8f0", border: 0, borderRadius: 8, padding: "10px 8px", fontSize: 14 },
  primary: { background: "#7CFF72", color: "#03100B", border: 0, borderRadius: 10, padding: "12px 18px", fontSize: 16, fontWeight: 700 },
  secondary: { background: "#173D28", color: "#e2e8f0", border: 0, borderRadius: 10, padding: "12px 18px", fontSize: 15 },
  row: { display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap", alignItems: "center" },
  barOuter: { height: 10, background: "#173D28", borderRadius: 5, overflow: "hidden" },
  barInner: { height: "100%", background: "#7CFF72" },
  video: { width: "100%", maxHeight: "60vh", background: "#000", borderRadius: 8 },
  summary: { fontWeight: 600, fontSize: 15, cursor: "pointer" },
  pre: { whiteSpace: "pre-wrap", fontSize: 11, color: "#94a3b8", marginTop: 10, wordBreak: "break-word" },
};
