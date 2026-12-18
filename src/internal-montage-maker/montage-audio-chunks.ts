/**
 * Joins the small decoded sound pieces (one per ~21 ms AAC packet) into ~1 s pieces before they are
 * scheduled in the offline mixer. Measured: the offline mixer's cost grows with the NUMBER of scheduled
 * sources (about 70 s for 5,600 pieces versus about 1 s for 120 pieces, same 120 s of sound), not the
 * amount of sound. Sound content, timing and gain are unchanged.
 */
export interface ChunkTarget {
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
}

export interface ChunkScheduler {
  /** Plays `buffer` from `offset` seconds for `dur` seconds, starting at `when` (output seconds). */
  add(buffer: AudioBuffer, when: number, offset: number, dur: number): void;
  flush(): void;
  /** Number of sources actually scheduled. */
  readonly scheduled: number;
}

export const COALESCE_SECONDS = 1;

export function createChunkScheduler(ctx: ChunkTarget, bus: AudioNode, seconds = COALESCE_SECONDS): ChunkScheduler {
  let parts: Float32Array[][] = [];
  let rate = 0;
  let channels = 0;
  let samples = 0;
  let start = 0;
  let end = 0;
  let scheduled = 0;

  const flush = () => {
    if (!samples) return;
    const buf = ctx.createBuffer(channels, samples, rate);
    for (let c = 0; c < channels; c++) {
      const dest = buf.getChannelData(c);
      let at = 0;
      for (const p of parts) { dest.set(p[c], at); at += p[c].length; }
    }
    const node = ctx.createBufferSource();
    node.buffer = buf;
    node.connect(bus);
    node.start(start);
    scheduled++;
    parts = [];
    samples = 0;
  };

  return {
    add(buffer, when, offset, dur) {
      const sr = buffer.sampleRate;
      const from = Math.max(0, Math.round(offset * sr));
      const n = Math.min(buffer.length - from, Math.round(dur * sr));
      if (n <= 0) return;
      const ch = buffer.numberOfChannels;
      const contiguous = samples > 0 && sr === rate && ch === channels && Math.abs(when - end) < 0.5 / sr + 1e-6;
      if (samples > 0 && (!contiguous || samples / rate >= seconds)) flush();
      if (!samples) { rate = sr; channels = ch; start = when; }
      parts.push(Array.from({ length: ch }, (_, c) => buffer.getChannelData(c).slice(from, from + n)));
      samples += n;
      end = start + samples / rate;
    },
    flush,
    get scheduled() { return scheduled; },
  };
}
