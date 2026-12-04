// Recording finalisation — turns a MediaRecorder MP4 into a standard MP4 before
// anyone previews, saves or shares it.
//
// Why this exists (P0, Samsung acceptance): Chrome's MediaRecorder writes MP4 as
// a *fragmented* file (moov + moof/mdat pairs, one fragment per keyframe
// interval ≈ 3.4 s). Its moov header is written before recording ends, so it
// declares mvhd duration 0 and a tkhd/mdhd duration covering only the FIRST
// fragment. The owner's affected Samsung file: mvhd 0, tkhd 3397 ms, two moof
// fragments, 6.23 s of real media. Samsung Gallery and WhatsApp trust that
// header — the clip shows as ~3 s and plays back wrongly (repeats).
//
// Fix: remux (packet copy, never re-encode) with the existing Mediabunny
// dependency into a non-fragmented MP4 whose headers state the real duration.
// The result is independently verified by parsing both files' boxes: same
// tracks, same sample count and same total sample bytes per track (proves a
// lossless copy), no fragments left, and correct movie/track durations.
// Any failure keeps the original recording and reports it — never a silent
// "success".
//
// WebM recordings are deliberately left untouched (WebM duration repair is a
// separate, out-of-scope item).

type Mediabunny = typeof import("mediabunny");

export type Mp4TrackSummary = {
  trackId: number;
  /** 'vide', 'soun', … */
  handler: string | null;
  /** mdhd timescale. */
  timescale: number;
  sampleCount: number;
  /** Sum of every sample's size — equal before/after proves the media bytes were copied, not re-encoded. */
  sampleBytes: number;
  /** Real media duration of the track, computed from the samples (not the header). */
  mediaDurationSeconds: number;
  /** What the tkhd header declares, in seconds (the value Samsung Gallery / WhatsApp show). */
  headerDurationSeconds: number;
};

export type Mp4Summary = {
  fragmented: boolean;
  fragmentCount: number;
  /** mvhd duration in seconds (0 when the header leaves it unset). */
  movieDurationSeconds: number;
  tracks: Mp4TrackSummary[];
};

export type FinaliseStatus =
  /** Fragmented MP4 remuxed to a standard MP4 and verified. */
  | "finalised"
  /** Nothing to do: already a standard MP4, or not an MP4 (WebM is out of scope). */
  | "not-needed"
  /** Remux or verification failed — the original recording is returned unchanged. */
  | "failed";

export type FinaliseResult = {
  blob: Blob;
  status: FinaliseStatus;
  /** Technical reason when status is "failed" (for diagnostics, not for coaches). */
  error: string | null;
  elapsedMs: number;
  /** Per-stage timings (ms) for ?diag diagnostics: read source, remux, verify output. */
  stages: { readMs: number; remuxMs: number; verifyMs: number };
  before: Mp4Summary | null;
  after: Mp4Summary | null;
};

/** Coach-facing, non-blocking warning shown when finalisation fails. */
export const FINALISE_WARNING_MESSAGE =
  "This video couldn't be fully prepared for sharing. It's saved, but some apps (e.g. Gallery, WhatsApp) may show the wrong length.";

/** Allowed gap between a track's real media duration before and after the remux. */
const DURATION_TOLERANCE_SECONDS = 0.1;

// ───────────────────────────── box parsing ─────────────────────────────

type Box = { type: string; start: number; content: number; end: number };

function fourcc(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);
}

function* childBoxes(b: Uint8Array, from: number, to: number): Generator<Box> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = from;
  while (p + 8 <= to) {
    let size = dv.getUint32(p);
    const type = fourcc(b, p + 4);
    let header = 8;
    if (size === 1) {
      if (p + 16 > to) return;
      size = Number(dv.getBigUint64(p + 8));
      header = 16;
    } else if (size === 0) {
      size = to - p;
    }
    if (size < header || p + size > to) return;
    yield { type, start: p, content: p + header, end: p + size };
    p += size;
  }
}

function findChild(b: Uint8Array, parent: Box, type: string): Box | null {
  for (const c of childBoxes(b, parent.content, parent.end)) if (c.type === type) return c;
  return null;
}

function findPath(b: Uint8Array, parent: Box, path: string[]): Box | null {
  let cur: Box | null = parent;
  for (const t of path) {
    if (!cur) return null;
    cur = findChild(b, cur, t);
  }
  return cur;
}

function u32(b: Uint8Array, at: number): number {
  return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at);
}

function u64(b: Uint8Array, at: number): number {
  return Number(new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(at));
}

/** Reads a full-box version byte and returns [version, payloadStartAfterVersionFlags]. */
function fullBox(b: Uint8Array, box: Box): [number, number] {
  return [b[box.content]!, box.content + 4];
}

type TrexDefaults = { duration: number; size: number };

type TrackAccumulator = Mp4TrackSummary & { fragmentEndTicks: number; trex: TrexDefaults };

function parseMoov(b: Uint8Array, moov: Box): { movieDurationSeconds: number; tracks: TrackAccumulator[] } {
  let movieTimescale = 1000;
  let movieDurationSeconds = 0;
  const mvhd = findChild(b, moov, "mvhd");
  if (mvhd) {
    const [v, p] = fullBox(b, mvhd);
    movieTimescale = v === 1 ? u32(b, p + 16) : u32(b, p + 8);
    const dur = v === 1 ? u64(b, p + 20) : u32(b, p + 12);
    movieDurationSeconds = movieTimescale > 0 ? dur / movieTimescale : 0;
  }

  const trexById = new Map<number, TrexDefaults>();
  const mvex = findChild(b, moov, "mvex");
  if (mvex) {
    for (const trex of childBoxes(b, mvex.content, mvex.end)) {
      if (trex.type !== "trex") continue;
      const p = trex.content + 4;
      trexById.set(u32(b, p), { duration: u32(b, p + 8), size: u32(b, p + 12) });
    }
  }

  const tracks: TrackAccumulator[] = [];
  for (const trak of childBoxes(b, moov.content, moov.end)) {
    if (trak.type !== "trak") continue;
    const tkhd = findChild(b, trak, "tkhd");
    let trackId = 0;
    let headerDurationSeconds = 0;
    if (tkhd) {
      const [v, p] = fullBox(b, tkhd);
      trackId = v === 1 ? u32(b, p + 16) : u32(b, p + 8);
      const dur = v === 1 ? u64(b, p + 24) : u32(b, p + 16);
      headerDurationSeconds = movieTimescale > 0 ? dur / movieTimescale : 0;
    }
    const mdhd = findPath(b, trak, ["mdia", "mdhd"]);
    let timescale = 0;
    if (mdhd) {
      const [v, p] = fullBox(b, mdhd);
      timescale = v === 1 ? u32(b, p + 16) : u32(b, p + 8);
    }
    const hdlr = findPath(b, trak, ["mdia", "hdlr"]);
    const handler = hdlr ? fourcc(b, hdlr.content + 8) : null;

    // Progressive (non-fragmented) sample tables.
    let sampleCount = 0;
    let sampleBytes = 0;
    let mediaTicks = 0;
    const stbl = findPath(b, trak, ["mdia", "minf", "stbl"]);
    if (stbl) {
      const stsz = findChild(b, stbl, "stsz");
      if (stsz) {
        const p = stsz.content + 4;
        const fixed = u32(b, p);
        sampleCount = u32(b, p + 4);
        if (fixed > 0) sampleBytes = fixed * sampleCount;
        else for (let i = 0; i < sampleCount; i += 1) sampleBytes += u32(b, p + 8 + i * 4);
      }
      const stts = findChild(b, stbl, "stts");
      if (stts) {
        const p = stts.content + 4;
        const n = u32(b, p);
        for (let i = 0; i < n; i += 1) mediaTicks += u32(b, p + 4 + i * 8) * u32(b, p + 8 + i * 8);
      }
    }

    tracks.push({
      trackId,
      handler,
      timescale,
      sampleCount,
      sampleBytes,
      mediaDurationSeconds: timescale > 0 ? mediaTicks / timescale : 0,
      headerDurationSeconds,
      fragmentEndTicks: 0,
      trex: trexById.get(trackId) ?? { duration: 0, size: 0 },
    });
  }
  return { movieDurationSeconds, tracks };
}

function applyMoof(b: Uint8Array, moof: Box, tracks: TrackAccumulator[]): void {
  for (const traf of childBoxes(b, moof.content, moof.end)) {
    if (traf.type !== "traf") continue;
    const tfhd = findChild(b, traf, "tfhd");
    if (!tfhd) continue;
    const tfhdFlags = u32(b, tfhd.content) & 0xffffff;
    let p = tfhd.content + 4;
    const trackId = u32(b, p);
    p += 4;
    const track = tracks.find((t) => t.trackId === trackId);
    if (!track) continue;
    if (tfhdFlags & 0x1) p += 8; // base-data-offset
    if (tfhdFlags & 0x2) p += 4; // sample-description-index
    let defaultDuration = track.trex.duration;
    let defaultSize = track.trex.size;
    if (tfhdFlags & 0x8) { defaultDuration = u32(b, p); p += 4; }
    if (tfhdFlags & 0x10) { defaultSize = u32(b, p); p += 4; }

    let fragmentStart = track.fragmentEndTicks;
    const tfdt = findChild(b, traf, "tfdt");
    if (tfdt) {
      const [v, q] = fullBox(b, tfdt);
      fragmentStart = v === 1 ? u64(b, q) : u32(b, q);
    }

    let ticks = 0;
    for (const trun of childBoxes(b, traf.content, traf.end)) {
      if (trun.type !== "trun") continue;
      const flags = u32(b, trun.content) & 0xffffff;
      let q = trun.content + 4;
      const count = u32(b, q);
      q += 4;
      if (flags & 0x1) q += 4; // data-offset
      if (flags & 0x4) q += 4; // first-sample-flags
      for (let i = 0; i < count; i += 1) {
        let duration = defaultDuration;
        let size = defaultSize;
        if (flags & 0x100) { duration = u32(b, q); q += 4; }
        if (flags & 0x200) { size = u32(b, q); q += 4; }
        if (flags & 0x400) q += 4;
        if (flags & 0x800) q += 4;
        ticks += duration;
        track.sampleBytes += size;
      }
      track.sampleCount += count;
    }
    track.fragmentEndTicks = Math.max(track.fragmentEndTicks, fragmentStart + ticks);
  }
}

async function readRange(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, Math.min(end, blob.size)).arrayBuffer());
}

/** Bytes fetched per Blob read while scanning. */
const SCAN_WINDOW_BYTES = 4 * 1024 * 1024;

/**
 * Windowed reader: each Blob read is an async round trip that, on a busy page
 * (the board's render loop keeps running), can wait a whole frame. Reading 4 MB
 * windows instead of one tiny read per box turns ~75 reads for a 2-minute clip
 * into a handful (measured 7.0 s → well under 1 s in the app).
 */
function windowedReader(blob: Blob) {
  let win: Uint8Array = new Uint8Array(0);
  let winStart = 0;
  return async (start: number, length: number): Promise<Uint8Array> => {
    if (start >= winStart && start + length <= winStart + win.length) {
      return win.subarray(start - winStart, start - winStart + length);
    }
    winStart = start;
    win = await readRange(blob, start, start + Math.max(length, SCAN_WINDOW_BYTES));
    return win.subarray(0, Math.min(length, win.length));
  };
}

/**
 * Summarises an MP4's structure: fragmented or not, header durations, and per-track
 * sample count / bytes / real media duration. Parses only box headers plus moov and
 * moof boxes (media data is never decoded or kept), reading in 4 MB windows.
 * Returns null when the bytes are not an MP4 (no ftyp/moov).
 */
export async function summariseMp4(blob: Blob): Promise<Mp4Summary | null> {
  let offset = 0;
  let sawFtyp = false;
  let moovInfo: ReturnType<typeof parseMoov> | null = null;
  const pendingMoofs: { bytes: Uint8Array; box: Box }[] = [];
  let fragmentCount = 0;
  const read = windowedReader(blob);

  while (offset + 8 <= blob.size) {
    const head = await read(offset, Math.min(16, blob.size - offset));
    let size = u32(head, 0);
    const type = fourcc(head, 4);
    let header = 8;
    if (size === 1) {
      if (head.length < 16) break;
      size = u64(head, 8);
      header = 16;
    } else if (size === 0) {
      size = blob.size - offset;
    }
    if (size < header || offset + size > blob.size) {
      // Truncated tail box: stop scanning (a truncated file fails verification below).
      break;
    }
    if (offset === 0 && type !== "ftyp") return null;
    if (type === "ftyp") sawFtyp = true;
    if (type === "moov" || type === "moof") {
      const bytes = await read(offset, size);
      const box: Box = { type, start: 0, content: header, end: size };
      if (type === "moov") {
        moovInfo = parseMoov(bytes, box);
      } else {
        fragmentCount += 1;
        if (moovInfo) applyMoof(bytes, box, moovInfo.tracks);
        else pendingMoofs.push({ bytes: bytes.slice(), box }); // own copy: the window moves on
      }
    }
    offset += size;
  }
  if (!sawFtyp || !moovInfo) return null;
  for (const m of pendingMoofs) applyMoof(m.bytes, m.box, moovInfo.tracks);

  const fragmented = fragmentCount > 0;
  return {
    fragmented,
    fragmentCount,
    movieDurationSeconds: moovInfo.movieDurationSeconds,
    tracks: moovInfo.tracks.map(({ fragmentEndTicks, trex: _trex, ...t }) => ({
      ...t,
      mediaDurationSeconds:
        fragmented && t.timescale > 0 ? Math.max(t.mediaDurationSeconds, fragmentEndTicks / t.timescale) : t.mediaDurationSeconds,
    })),
  };
}

/**
 * Checks a finalised file against its source. Returns null when it is a faithful,
 * standard MP4 copy, or a reason string when it is not.
 */
export function verifyFinalisedMp4(before: Mp4Summary, after: Mp4Summary): string | null {
  if (after.fragmented) return "output is still fragmented";
  if (after.tracks.length !== before.tracks.length) {
    return `track count changed (${before.tracks.length} → ${after.tracks.length})`;
  }
  let longest = 0;
  const matched = new Set<Mp4TrackSummary>();
  for (const src of before.tracks) {
    const out = after.tracks.find((t) => t.handler === src.handler && !matched.has(t)) ?? null;
    if (!out) return `missing ${src.handler ?? "unknown"} track`;
    matched.add(out);
    if (out.sampleCount !== src.sampleCount) {
      return `${src.handler} sample count changed (${src.sampleCount} → ${out.sampleCount})`;
    }
    if (out.sampleBytes !== src.sampleBytes) {
      return `${src.handler} sample bytes changed (${src.sampleBytes} → ${out.sampleBytes}) — not a lossless copy`;
    }
    if (Math.abs(out.mediaDurationSeconds - src.mediaDurationSeconds) > DURATION_TOLERANCE_SECONDS) {
      return `${src.handler} media duration changed (${src.mediaDurationSeconds.toFixed(3)}s → ${out.mediaDurationSeconds.toFixed(3)}s)`;
    }
    if (Math.abs(out.headerDurationSeconds - out.mediaDurationSeconds) > DURATION_TOLERANCE_SECONDS) {
      return `${src.handler} header duration ${out.headerDurationSeconds.toFixed(3)}s does not match media ${out.mediaDurationSeconds.toFixed(3)}s`;
    }
    longest = Math.max(longest, out.mediaDurationSeconds);
  }
  if (Math.abs(after.movieDurationSeconds - longest) > DURATION_TOLERANCE_SECONDS) {
    return `movie duration ${after.movieDurationSeconds.toFixed(3)}s does not match media ${longest.toFixed(3)}s`;
  }
  return null;
}

// ───────────────────────────── remux ─────────────────────────────

/**
 * Collects positioned writes from Mediabunny's StreamTarget into Blob parts.
 *
 * Memory: the remux streams packets straight through (moov written at the end,
 * the layout Android's own MediaMuxer uses for camera recordings), so the output
 * is held once, as these parts, instead of the ~4.5× peak an in-memory fast-start
 * remux needs. Writes are almost always appends; the occasional back-patch (the
 * mdat size written last) is overlaid onto the parts already held.
 */
export class PositionedPartsSink {
  private parts: { pos: number; bytes: Uint8Array<ArrayBuffer> }[] = [];
  private end = 0;

  get size(): number {
    return this.end;
  }

  write(data: Uint8Array, position: number): void {
    if (data.byteLength === 0) return;
    if (position > this.end) {
      this.parts.push({ pos: this.end, bytes: new Uint8Array(position - this.end) });
      this.end = position;
    }
    if (position === this.end) {
      this.parts.push({ pos: position, bytes: data.slice() });
      this.end += data.byteLength;
      return;
    }
    // Overlay onto bytes already held, then append whatever runs past the end.
    const writeEnd = position + data.byteLength;
    for (const part of this.parts) {
      const partEnd = part.pos + part.bytes.byteLength;
      if (partEnd <= position || part.pos >= writeEnd) continue;
      const from = Math.max(position, part.pos);
      const to = Math.min(writeEnd, partEnd);
      part.bytes.set(data.subarray(from - position, to - position), from - part.pos);
    }
    if (writeEnd > this.end) {
      this.parts.push({ pos: this.end, bytes: data.slice(this.end - position) });
      this.end = writeEnd;
    }
  }

  /** Hands the parts to a Blob and releases them. */
  toBlob(type: string): Blob {
    const blob = new Blob(this.parts.map((p) => p.bytes), { type });
    this.parts = [];
    return blob;
  }
}

let defaultEngine: Promise<Mediabunny> | null = null;
/** Lazy: the Mediabunny engine is only downloaded when a recording actually needs finalising. */
function loadDefaultEngine(): Promise<Mediabunny> {
  if (!defaultEngine) {
    defaultEngine = import("mediabunny").catch((err) => {
      defaultEngine = null;
      throw err;
    });
  }
  return defaultEngine;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}

export type FinaliseDeps = {
  /** Injected for tests; defaults to a lazy import of the existing Mediabunny dependency. */
  loadEngine?: () => Promise<Mediabunny>;
};

/**
 * Finalises a MediaRecorder recording for preview/save/share.
 *
 * - Fragmented MP4 → lossless packet-copy remux into a standard (non-fragmented) MP4,
 *   then verified against the source. Status "finalised".
 * - Standard MP4 or non-MP4 (e.g. WebM) → returned unchanged. Status "not-needed".
 * - Any error or failed verification → the ORIGINAL blob is returned unchanged with
 *   status "failed" and the reason, so the caller can warn the coach.
 *
 * Never throws.
 */
export async function finaliseRecordedClip(blob: Blob, deps: FinaliseDeps = {}): Promise<FinaliseResult> {
  const started = now();
  const stages = { readMs: 0, remuxMs: 0, verifyMs: 0 };
  let mark = started;
  const lap = (stage: keyof typeof stages) => {
    const t = now();
    stages[stage] = Math.round(t - mark);
    mark = t;
  };
  const result = (status: FinaliseStatus, out: Blob, error: string | null, before: Mp4Summary | null, after: Mp4Summary | null): FinaliseResult => ({
    blob: out,
    status,
    error,
    elapsedMs: Math.round(now() - started),
    stages,
    before,
    after,
  });

  const baseType = (blob.type || "").split(";")[0]!.trim().toLowerCase();
  if (baseType && baseType !== "video/mp4") return result("not-needed", blob, null, null, null);

  let before: Mp4Summary | null = null;
  try {
    before = await summariseMp4(blob);
    lap("readMs");
  } catch (err) {
    return result("failed", blob, `could not read recording: ${errorText(err)}`, null, null);
  }
  if (!before) {
    // Labelled MP4 but no readable MP4 structure — keep it, but don't claim it's fine.
    return baseType === "video/mp4"
      ? result("failed", blob, "recording is not a readable MP4", null, null)
      : result("not-needed", blob, null, null, null);
  }
  if (!before.fragmented) return result("not-needed", blob, null, before, before);

  try {
    const mb = await (deps.loadEngine ?? loadDefaultEngine)();
    const input = new mb.Input({ source: new mb.BlobSource(blob), formats: [mb.MP4] });
    const sink = new PositionedPartsSink();
    const target = new mb.StreamTarget(
      new WritableStream({ write: (chunk: { data: Uint8Array; position: number }) => sink.write(chunk.data, chunk.position) }),
      { chunked: true, chunkSize: 4 * 1024 * 1024 },
    );
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: false }), target });
    try {
      const conversion = await mb.Conversion.init({ input, output, showWarnings: false });
      if (!conversion.isValid || conversion.discardedTracks.length > 0) {
        const reasons = conversion.discardedTracks.map((d) => `${d.track.type}:${d.reason}`).join(", ");
        return result("failed", blob, `remux would drop tracks (${reasons || "invalid conversion"})`, before, null);
      }
      await conversion.execute();
    } finally {
      input.dispose?.();
    }
    lap("remuxMs");
    if (sink.size === 0) return result("failed", blob, "remux produced no output", before, null);
    const finalised = sink.toBlob("video/mp4");
    const after = await summariseMp4(finalised);
    lap("verifyMs");
    if (!after) return result("failed", blob, "remuxed file is not a readable MP4", before, null);
    const problem = verifyFinalisedMp4(before, after);
    if (problem) return result("failed", blob, `verification failed: ${problem}`, before, after);
    return result("finalised", finalised, null, before, after);
  } catch (err) {
    return result("failed", blob, `remux failed: ${errorText(err)}`, before, null);
  }
}
