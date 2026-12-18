// @vitest-environment jsdom
// V1.1: slow-motion playback inside the workspace: seeking, marks, tab switching, new video.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PairCreationsWorkspace from "./PairCreationsWorkspace";
import MatchClipperScreen, { type ClipperEngine } from "../internal-match-clipper/MatchClipperScreen";
import type { SourceProbe } from "../internal-match-clipper/clip-export";

const PROBE: SourceProbe = { duration: 4620, width: 854, height: 480, videoCodec: "avc", audioCodec: "aac", hasAudio: true, blocker: null, scan: null, readFailure: null, audioTracks: [], audioTrackId: null };
let mediaTime = 0;
beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/internal/match-clipper");
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  mediaTime = 0;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:match"), revokeObjectURL: vi.fn() }));
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { configurable: true, get: () => mediaTime, set: (v: number) => { mediaTime = v; } });
  Object.defineProperty(HTMLMediaElement.prototype, "duration", { configurable: true, get: () => 4620 });
  Object.defineProperty(HTMLMediaElement.prototype, "paused", { configurable: true, get: () => true });
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined);
  HTMLMediaElement.prototype.pause = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const eng = { probe: vi.fn(async () => PROBE), exportClip: vi.fn() } as unknown as ClipperEngine;
const Clipper = () => <MatchClipperScreen engine={eng} />;
const Maker = () => <p>maker</p>;
const file = (n = "final.mp4") => { const f = new File([new Uint8Array(4)], n, { type: "video/mp4" }); Object.defineProperty(f, "size", { value: 451_000_000 }); return f; };
async function open(f = file()) {
  fireEvent.change(screen.getByLabelText("Match video file"), { target: { files: [f] } });
  const v = document.querySelector("video")!;
  await act(async () => { fireEvent.loadedMetadata(v); });
  return v;
}
const radio = (s: string) => screen.getByRole("radio", { name: `Playback speed ${s}` });

describe("slow-motion playback in the Clip Editor", () => {
  it("defaults to 1×, slows playback, and leaves time, seeking and marks alone", async () => {
    render(<PairCreationsWorkspace Maker={Maker} Clipper={Clipper} />);
    const v = await open();
    expect(radio("1×").getAttribute("aria-checked")).toBe("true");
    expect(v.playbackRate).toBe(1);
    fireEvent.click(radio("0.25×"));
    expect(v.playbackRate).toBe(0.25);
    expect(radio("0.25×").getAttribute("aria-checked")).toBe("true");
    // seeking works the same, and marks use real media time (not scaled by speed)
    fireEvent.click(screen.getByRole("button", { name: "Forward 10 seconds" }));
    expect(mediaTime).toBe(10);
    fireEvent.click(screen.getByRole("button", { name: "Mark Start" }));
    mediaTime = 16; fireEvent.timeUpdate(v);
    fireEvent.click(screen.getByRole("button", { name: "Mark End" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Clip" }));
    const store = JSON.parse(window.localStorage.getItem("paircvision_internal_match_clipper_v1") ?? "{}");
    const clip = Object.values(store.projects ?? {}).flatMap((p) => (p as { clips: { start: number; end: number }[] }).clips)[0] ?? (store.projects ?? [])[0]?.clips?.[0];
    expect(clip).toMatchObject({ start: 10, end: 16 });
    expect(v.playbackRate).toBe(0.25);
  });

  it("keeps the chosen speed through a tab switch (paused meanwhile), and resets to 1× for a different video", async () => {
    render(<PairCreationsWorkspace Maker={Maker} Clipper={Clipper} />);
    const v = await open();
    fireEvent.click(radio("0.5×"));
    fireEvent.click(screen.getByRole("tab", { name: "Creation Studio" }));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Match Clipper" }));
    expect(document.querySelector("video")).toBe(v);
    expect(v.playbackRate).toBe(0.5);
    expect(radio("0.5×").getAttribute("aria-checked")).toBe("true");
    const v2 = await open(file("other.mp4"));
    expect(radio("1×").getAttribute("aria-checked")).toBe("true");
    expect(v2.playbackRate).toBe(1);
  });
});
