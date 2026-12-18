import { describe, expect, it } from "vitest";
import { FADE_SECONDS } from "./montage-plan";
import { schedulePreview } from "./music-preview";

function fakeCtx() {
  const gainCalls: [string, number, number][] = [];
  const starts: [number, number, number][] = [];
  const node = () => ({ connect: () => undefined });
  const ctx = {
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    createGain: () => ({
      ...node(),
      gain: {
        setValueAtTime: (v: number, t: number) => gainCalls.push(["set", v, t]),
        linearRampToValueAtTime: (v: number, t: number) => gainCalls.push(["ramp", v, t]),
      },
    }),
    createBufferSource: () => ({ ...node(), buffer: null, start: (w: number, o: number, d: number) => starts.push([w, o, d]) }),
  };
  return { ctx: ctx as unknown as Parameters<typeof schedulePreview>[0], gainCalls, starts };
}

const buffer = { duration: 40 } as AudioBuffer;
const track = { file: new File([], "song.mp3"), duration: 40, start: 10, loop: false };

describe("schedulePreview", () => {
  it("plays from the chosen start for the montage length at the chosen volume", () => {
    const { ctx, gainCalls, starts } = fakeCtx();
    const r = schedulePreview(ctx, buffer, track, { musicVolume: 0.5, fadeIn: false, fadeOut: false }, 20, 1);
    expect(r.seconds).toBe(20);
    expect(starts).toEqual([[1, 10, 20]]);
    expect(gainCalls).toEqual([["set", 0.5, 1], ["ramp", 0.5, 21]]);
  });

  it("loops from the track's beginning and fades in and out like the MP4", () => {
    const { ctx, gainCalls, starts } = fakeCtx();
    const r = schedulePreview(ctx, buffer, { ...track, loop: true }, { musicVolume: 1, fadeIn: true, fadeOut: true }, 45, 0);
    expect(r.seconds).toBe(45);
    expect(starts).toEqual([[0, 10, 30], [30, 0, 15]]);
    expect(gainCalls).toEqual([["set", 0, 0], ["ramp", 1, FADE_SECONDS], ["ramp", 1, 45 - FADE_SECONDS], ["ramp", 0, 45]]);
  });

  it("stops where the track ends when not looping", () => {
    const { ctx, starts } = fakeCtx();
    expect(schedulePreview(ctx, buffer, track, { musicVolume: 1, fadeIn: false, fadeOut: false }, 45, 0).seconds).toBe(30);
    expect(starts).toEqual([[0, 10, 30]]);
  });
});
