/**
 * Turns a Tactical Slate routine into the recorded "take" the 3D renderer plays.
 * Read-only: player movement and ball flight come from the Slate playback timeline
 * itself; nothing is stored or written back to the board.
 *
 * Slate records no pass type and no ball height, so both are inferred here:
 * a pass shorter than HANDPASS_MAX_M is shown as a handpass, anything longer as a kick.
 */
import {
  compileSlatePlaybackTimeline,
  sampleSlatePlaybackTimeline,
  type TimelineSnapshot,
} from "../../engine/pixi/slatePlaybackTimeline";

export const DT = 0.05;
export const HANDPASS_MAX_M = 15;
export const PITCH = { width: 90, length: 145, goalX: 45 } as const;
/** Seconds held on the opening shape (time for a kickout run-up) and on the final one. */
const LEAD_S = 2.6;
const TAIL_S = 1.6;
const MATCH_RUN_MPS = 7.5;
/** Bounds on the slow-down: below 3 the ball is a blur, above 6 it floats. */
const MIN_SLOW = 3;
const MAX_SLOW = 6;
const LOOSE_KICK_MIN_M = 4;

export type ReplayKit = {
  jersey: string;
  shorts: string;
  socks: string;
  trim: string;
  style: "plain" | "sash" | "hoops" | "hoop";
};
export type ReplayPlayer = { id: string; number: number; team: "BLUE" | "RED"; keeper: boolean; kit: ReplayKit };

export type ReplayEvent = {
  type: "kickout" | "kick" | "hand";
  kickout: boolean;
  from: string;
  to: string | null;
  t0: number;
  t1: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  apex: number;
  h0: number;
  h1: number;
  reset?: boolean;
};

export type ReplayFrame = { p: [number, number][]; b: [number, number, number]; o: string | null };

export type ReplayTake = {
  ids: string[];
  frames: ReplayFrame[];
  log: ReplayEvent[];
  dur: number;
  /** Average replay seconds per board second: Slate movement is far faster than people run. */
  K: number;
  notes: never[];
  resets: never[];
  nudge: (id: string, t: number) => [number, number] | null;
  next: (t: number) => ReplayEvent | undefined;
};

/**
 * Slate stores 0–100 in both directions; its world is 160×100 with the endlines at
 * x = 2 and 158 and the sidelines at y = 2 and 98. Returns [across, along] in metres.
 * `turned` rotates the pitch half a turn so the routine starts at the near end.
 */
export function toPitchMetres(x: number, y: number, turned = false): [number, number] {
  const across = ((98 - y) * PITCH.width) / 96;
  const along = ((x * 1.6 - 2) * PITCH.length) / 156;
  return turned ? [PITCH.width - across, PITCH.length - along] : [across, along];
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function buildReplayTake(path: readonly TimelineSnapshot[], players: readonly ReplayPlayer[]): ReplayTake | null {
  if (path.length < 2) return null;
  const present = players.filter((player) => path[0]!.players.some((entry) => entry.id === player.id));
  if (present.length === 0) return null;
  const timeline = compileSlatePlaybackTimeline(path);
  const totalMs = timeline.totalDurationMs;
  const ids = present.map((player) => player.id);
  const keepers = new Set(present.filter((player) => player.keeper).map((player) => player.id));

  const ball0 = path[0]!.football[0];
  const turned = ball0 ? ball0.x > 50 : false;
  const M = (x: number, y: number) => toPitchMetres(x, y, turned);

  // Positions carry forward for anyone a segment does not animate.
  const last = new Map(path[0]!.players.map((entry) => [entry.id, M(entry.x, entry.y)]));
  const positionsAt = (ms: number) => {
    const sample = sampleSlatePlaybackTimeline(timeline, ms);
    for (const player of sample.players) last.set(player.id, M(player.x, player.y));
    return sample;
  };

  // Each phase is slowed just enough for its quickest run to be a human sprint, so
  // one long run does not put the whole routine into slow motion.
  let previous = new Map(last);
  const phases = timeline.segments.map(({ startMs, durationMs }) => {
    let peak = 0;
    let at = 0;
    while (at < durationMs) {
      const step = Math.min(25, durationMs - at);
      at += step;
      positionsAt(startMs + at);
      for (const id of ids) {
        const a = previous.get(id);
        const b = last.get(id);
        if (a && b && step > 1) peak = Math.max(peak, Math.hypot(b[0] - a[0], b[1] - a[1]) / (step / 1000));
      }
      previous = new Map(last);
    }
    return { startMs, durationMs, slow: Math.max(MIN_SLOW, Math.min(MAX_SLOW, peak / MATCH_RUN_MPS)) };
  });
  const playS = phases.reduce((sum, phase) => sum + (phase.durationMs / 1000) * phase.slow, 0);
  const K = totalMs > 0 ? playS / (totalMs / 1000) : MIN_SLOW;
  /** Replay seconds after the lead-in → board timeline ms. */
  const boardMs = (seconds: number) => {
    let left = seconds;
    for (const phase of phases) {
      const length = (phase.durationMs / 1000) * phase.slow;
      if (left < length) return phase.startMs + Math.max(0, left / phase.slow) * 1000;
      left -= length;
    }
    return totalMs;
  };

  for (const entry of path[0]!.players) last.set(entry.id, M(entry.x, entry.y));
  const startHolder = ball0 && !ball0.isFree ? ball0.attachedPlayerId : null;
  const dur = LEAD_S + playS + TAIL_S;
  const count = Math.round(dur / DT);
  const frames: ReplayFrame[] = [];
  for (let i = 0; i <= count; i += 1) {
    const ms = i * DT <= LEAD_S ? 0 : boardMs(i * DT - LEAD_S);
    let holder = startHolder;
    let ball: [number, number] = ball0 ? M(ball0.x, ball0.y) : [PITCH.goalX, PITCH.length / 2];
    if (ms > 0) {
      const sample = positionsAt(ms);
      const state = sample.balls.find((entry) => entry.id === ball0?.id) ?? sample.balls[0];
      if (state) {
        holder = state.kind === "attached" || state.kind === "pickup" ? state.attachedPlayerId : null;
        ball = M(state.x, state.y);
      }
    }
    if (holder && !last.has(holder)) holder = null;
    frames.push({
      p: ids.map((id) => [...(last.get(id) as [number, number])] as [number, number]),
      b: [ball[0], ball[1], holder ? 1.3 : 0.17],
      o: holder,
    });
  }

  // Ball events, read off who holds the ball from one frame to the next.
  const log: ReplayEvent[] = [];
  const addEvent = (from: string, to: string | null, start: number, end: number) => {
    const a = frames[start]!.b;
    const b = frames[end]!.b;
    // Pass length is player to player: the carried ball sits a few metres off its holder.
    const passer = frames[start]!.p[ids.indexOf(from)]!;
    const receiver = to ? frames[end]!.p[ids.indexOf(to)] : undefined;
    const distance = receiver ? Math.hypot(receiver[0] - passer[0], receiver[1] - passer[1]) : Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!to && distance < LOOSE_KICK_MIN_M) return;
    const hand = to !== null && distance < HANDPASS_MAX_M;
    const kickout = !hand && keepers.has(from);
    const flight = (end - start) * DT;
    log.push({
      type: hand ? "hand" : kickout ? "kickout" : "kick",
      kickout,
      from,
      to,
      t0: start * DT,
      t1: end * DT,
      x0: a[0],
      y0: a[1],
      x1: b[0],
      y1: b[1],
      apex: hand ? 0.5 : Math.min((9.81 * flight * flight) / 8, Math.max(1.5, distance * 0.18), 10),
      h0: hand ? 1.1 : 0.2,
      h1: to ? 1.4 : 0.17,
    });
  };
  let holder = startHolder;
  let released = -1;
  for (let i = 1; i <= count; i += 1) {
    const now = frames[i]!.o;
    if (now === null) {
      if (holder && released < 0) released = i;
      continue;
    }
    if (holder && now !== holder) {
      // A very short pass can change hands between two frames with no flight.
      const start = released >= 0 ? released : Math.max(0, i - 6);
      addEvent(holder, now, start, i);
    }
    holder = now;
    released = -1;
  }
  if (holder && released >= 0) {
    // Released and never gathered: a shot or a ball into space. It lands where it stops.
    let end = count;
    const rest = frames[count]!.b;
    while (end > released + 1 && Math.hypot(frames[end - 1]!.b[0] - rest[0], frames[end - 1]!.b[1] - rest[1]) < 0.05) end -= 1;
    addEvent(holder, null, released, end);
  }

  // Ball height along each flight; a direct handover also needs the ball in the air.
  for (const event of log) {
    for (let i = Math.round(event.t0 / DT); i < Math.round(event.t1 / DT) && i < frames.length; i += 1) {
      const u = (i * DT - event.t0) / Math.max(DT, event.t1 - event.t0);
      const frame = frames[i]!;
      if (frame.o !== null) {
        frame.b = [lerp(event.x0, event.x1, u), lerp(event.y0, event.y1, u), 0];
        frame.o = null;
      }
      frame.b[2] = lerp(event.h0, event.h1, u) + event.apex * 4 * u * (1 - u);
    }
  }

  // A goalkeeper's kickout is struck off the ground, after a step back and a run-up.
  const runUp = log.find((event) => event.kickout && event.from === startHolder && event.t0 >= 2);
  let kickDir: [number, number] = [0, 1];
  if (runUp) {
    const index = ids.indexOf(runUp.from);
    const spot = frames[Math.round(runUp.t0 / DT) - 1]!.p[index]!;
    const length = Math.hypot(runUp.x1 - spot[0], runUp.y1 - spot[1]) || 1;
    kickDir = [(runUp.x1 - spot[0]) / length, (runUp.y1 - spot[1]) / length];
    const teed: [number, number, number] = [spot[0] + kickDir[0] * 0.65, spot[1] + kickDir[1] * 0.65, 0.17];
    for (let i = 0; i < Math.round(runUp.t0 / DT); i += 1) {
      frames[i]!.b = [...teed];
      frames[i]!.o = null;
    }
    runUp.x0 = teed[0];
    runUp.y0 = teed[1];
  }
  const smooth = (u: number) => {
    const k = Math.max(0, Math.min(1, u));
    return k * k * (3 - 2 * k);
  };
  const nudge = (id: string, t: number): [number, number] | null => {
    if (!runUp || id !== runUp.from) return null;
    const back = smooth((t - (runUp.t0 - 2.4)) / 0.9) * (1 - smooth((t - (runUp.t0 - 1.1)) / 1.1));
    return back > 0 ? [-kickDir[0] * 2.2 * back, -kickDir[1] * 2.2 * back] : null;
  };

  return {
    ids,
    frames,
    log,
    dur: count * DT,
    K,
    notes: [],
    resets: [],
    nudge,
    next: (t: number) => log.find((event) => event.kickout && event.t0 >= t - 0.05),
  };
}

export function frameAt(take: ReplayTake, t: number): ReplayFrame {
  const k = Math.max(0, Math.min(take.frames.length - 1, t / DT));
  const i = Math.floor(k);
  const a = take.frames[i]!;
  const b = take.frames[Math.min(i + 1, take.frames.length - 1)]!;
  const f = k - i;
  return {
    p: a.p.map((q, n) => [lerp(q[0], b.p[n]![0], f), lerp(q[1], b.p[n]![1], f)]),
    b: [lerp(a.b[0], b.b[0], f), lerp(a.b[1], b.b[1], f), lerp(a.b[2], b.b[2], f)],
    o: a.o,
  };
}
