// Live music preview for the Sound section: plays the chosen track on the phone's speaker
// exactly as the MP4 will use it (start, volume, loop, fades, montage length). Playback only;
// the MP4 renderer does not use this file.
import { musicGainPoints, musicPasses, musicWindow, type AudioSettings, type MusicTrack } from "./montage-plan";

export interface MusicPlayback {
  stop(): void;
  /** Resolves when playback ends by itself or is stopped. */
  ended: Promise<void>;
}

type PreviewContext = Pick<AudioContext, "currentTime" | "destination" | "createGain" | "createBufferSource">;

let cached: { file: File; buffer: AudioBuffer } | null = null;

/** Schedules the preview on `ctx` starting at `t0`; returns the scheduled sources and how long it plays. */
export function schedulePreview(
  ctx: PreviewContext,
  buffer: AudioBuffer,
  music: MusicTrack,
  audio: Pick<AudioSettings, "musicVolume" | "fadeIn" | "fadeOut">,
  montageSeconds: number,
  t0: number,
): { sources: AudioBufferSourceNode[]; seconds: number } {
  const track = { ...music, duration: Math.min(music.duration, buffer.duration) };
  const seconds = musicWindow(track, montageSeconds).playSeconds;
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  const pts = musicGainPoints(audio.musicVolume, seconds, audio.fadeIn, audio.fadeOut);
  gain.gain.setValueAtTime(pts[0]?.[1] ?? 0, t0);
  for (const [t, g] of pts.slice(1)) gain.gain.linearRampToValueAtTime(g, t0 + t);
  const sources = musicPasses(track, montageSeconds).map(([at, from, len]) => {
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(gain);
    node.start(t0 + at, from, len);
    return node;
  });
  return { sources, seconds };
}

export async function playMusicPreview(
  music: MusicTrack,
  audio: Pick<AudioSettings, "musicVolume" | "fadeIn" | "fadeOut">,
  montageSeconds: number,
): Promise<MusicPlayback> {
  // Created before any await so the tap still counts as the user gesture that allows sound.
  const ctx = new AudioContext();
  let finish: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => { finish = resolve; });
  let stopped = false;
  let timer = 0;
  let sources: AudioBufferSourceNode[] = [];
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    for (const s of sources) { try { s.stop(); } catch { /* not started */ } }
    void ctx.close().catch(() => undefined);
    finish();
  };
  try {
    void ctx.resume().catch(() => undefined);
    if (cached?.file !== music.file) {
      cached = null;
      cached = { file: music.file, buffer: await ctx.decodeAudioData(await music.file.arrayBuffer()) };
    }
    if (stopped) return { stop, ended };
    const plan = schedulePreview(ctx, cached.buffer, music, audio, montageSeconds, ctx.currentTime + 0.05);
    sources = plan.sources;
    timer = window.setTimeout(stop, (plan.seconds + 0.2) * 1000);
  } catch (err) {
    if (stopped) return { stop, ended };
    stop();
    throw new Error(`${music.file.name}: this phone could not play the music preview (${(err as Error)?.message ?? err}).`);
  }
  return { stop, ended };
}

/** Frees the decoded track (called when the music is removed or the screen closes). */
export function forgetMusicPreview(): void {
  cached = null;
}
