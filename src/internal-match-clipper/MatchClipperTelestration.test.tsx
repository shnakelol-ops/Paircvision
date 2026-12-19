// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import MatchClipperScreen, { type ClipperEngine } from "./MatchClipperScreen";
import type { SourceProbe } from "./clip-export";
import { loadClipperStore } from "./clip-storage";

const overlay = vi.hoisted(() => ({ props: null as null | { video: HTMLVideoElement; sourceId: string; sourceName: string; onClose: () => void } }));
vi.mock("../internal-telestration/TelestrationOverlay", () => ({ default: (p: NonNullable<typeof overlay.props>) => { overlay.props = p; return <div data-testid="tele-overlay" />; } }));

const OK_PROBE: SourceProbe = { duration: 4620, width: 854, height: 480, videoCodec: "avc", audioCodec: "aac", hasAudio: true, blocker: null, scan: null, readFailure: null, audioTracks: [], audioTrackId: null };
let mediaTime = 0;
beforeEach(() => {
  window.localStorage.clear(); window.history.replaceState(null, "", "/internal/match-clipper"); mediaTime = 0; overlay.props = null;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:match"), revokeObjectURL: vi.fn() }));
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { configurable: true, get: () => mediaTime, set: (v: number) => { mediaTime = v; } });
  Object.defineProperty(HTMLMediaElement.prototype, "duration", { configurable: true, get: () => 4620 });
  Object.defineProperty(HTMLMediaElement.prototype, "paused", { configurable: true, get: () => true });
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined); HTMLMediaElement.prototype.pause = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const engine = (): ClipperEngine => ({ probe: vi.fn(async () => OK_PROBE), exportClip: vi.fn() as unknown as ClipperEngine["exportClip"] });
const file = () => { const f = new File([new Uint8Array(4)], "final.mp4", { type: "video/mp4" }); Object.defineProperty(f, "size", { value: 451_000_000 }); return f; };
async function open(loaded = true) { fireEvent.change(screen.getByLabelText("Match video file"), { target: { files: [file()] } }); const v = document.querySelector("video")!; if (loaded) await act(async () => { fireEvent.loadedMetadata(v); }); return v; }
const at = (t: number, v: HTMLVideoElement) => { mediaTime = t; fireEvent.timeUpdate(v); };

describe("Match Clipper — Telestrate this frame (Phase 1)", () => {
  it("is offered only once a video is open and its metadata has loaded", async () => {
    render(<MatchClipperScreen engine={engine()} />);
    expect(screen.queryByTestId("mc-telestrate")).toBeNull();
    await open(false); expect((screen.getByTestId("mc-telestrate") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.loadedMetadata(document.querySelector("video")!); }); expect((screen.getByTestId("mc-telestrate") as HTMLButtonElement).disabled).toBe(false);
  });
  it("pauses and hands the player, the video identity and the file name to the editor", async () => {
    render(<MatchClipperScreen engine={engine()} />); const v = await open(); at(1529, v);
    fireEvent.click(screen.getByTestId("mc-telestrate"));
    expect(await screen.findByTestId("tele-overlay")).toBeTruthy(); expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(overlay.props?.video).toBe(v); expect(overlay.props?.sourceName).toBe("final.mp4"); expect(overlay.props?.sourceId).toContain("final.mp4"); expect(mediaTime).toBe(1529);
  });
  it("closing the editor returns to the same position with marks and saved clips untouched", async () => {
    render(<MatchClipperScreen engine={engine()} />); const v = await open();
    at(100, v); fireEvent.click(screen.getByRole("button", { name: "Mark Start" })); at(106, v); fireEvent.click(screen.getByRole("button", { name: "Mark End" })); fireEvent.click(screen.getByRole("button", { name: "Save Clip" }));
    at(250, v); fireEvent.click(screen.getByRole("button", { name: "Mark Start" }));
    const stored = JSON.stringify(loadClipperStore().store.projects[0].clips); const marks = document.querySelector(".mc-marks")!.textContent;
    fireEvent.click(screen.getByTestId("mc-telestrate")); await screen.findByTestId("tele-overlay"); act(() => overlay.props!.onClose());
    expect(screen.queryByTestId("tele-overlay")).toBeNull(); expect(mediaTime).toBe(250); expect(document.querySelector(".mc-marks")!.textContent).toBe(marks);
    expect(JSON.stringify(loadClipperStore().store.projects[0].clips)).toBe(stored); expect(screen.getByText("Clips (1)")).toBeTruthy();
  });
  it("does not rely on or change the clip/montage storage", async () => {
    render(<MatchClipperScreen engine={engine()} />); const v = await open(); at(10, v); const before = JSON.stringify(window.localStorage);
    fireEvent.click(screen.getByTestId("mc-telestrate")); await screen.findByTestId("tele-overlay"); act(() => overlay.props!.onClose()); expect(JSON.stringify(window.localStorage)).toBe(before);
  });
});
