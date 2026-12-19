// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";

const ed = vi.hoisted(() => ({ dirty: false, doc: { plane: [], items: [] as unknown[], nextId: 1 }, destroyed: 0, exports: 0, opts: null as null | { onRequestClose?: () => void; onDirtyChange?: (d: boolean) => void; fileName?: string }, loaded: null as unknown }));
vi.mock("./editor/editor", () => ({
  mountTelestrationEditor: (_h: HTMLElement, opts: typeof ed.opts) => { ed.opts = opts; return { loadFrame: (_c: unknown, d: unknown) => { ed.loaded = d; return { width: 640, height: 360, scaled: false, sourceWidth: 640, sourceHeight: 360 }; }, getDoc: () => JSON.parse(JSON.stringify(ed.doc)), isDirty: () => ed.dirty, markSaved: () => { ed.dirty = false; }, requestExport: () => { ed.exports++; }, exportBlob: async () => new Blob(), destroy: () => { ed.destroyed++; } }; },
}));
const cap = vi.hoisted(() => ({ fail: null as null | string, time: 12.5, blank: false }));
vi.mock("./frame-capture", async (orig) => { const real = await orig<typeof import("./frame-capture")>(); return { ...real, captureVideoFrame: () => { if (cap.fail) throw new real.FrameCaptureError("not-ready", cap.fail); return { canvas: document.createElement("canvas"), time: cap.time, width: 640, height: 360, looksBlank: cap.blank }; } }; });

import TelestrationOverlay, { exportFileName } from "./TelestrationOverlay";
import { clearDraft, draftKey } from "./drafts";

function video() { const v = document.createElement("video"); v.pause = vi.fn(); let t = 12.5; Object.defineProperty(v, "currentTime", { get: () => t, set: (x: number) => { t = x; } }); return v; }
const SRC = "final.mp4:100";

beforeEach(() => { ed.dirty = false; ed.doc = { plane: [], items: [], nextId: 1 }; ed.destroyed = 0; ed.exports = 0; ed.loaded = null; cap.fail = null; cap.blank = false; clearDraft(draftKey(SRC, 12.5)); window.history.replaceState(null, "", "/internal/match-clipper"); });
afterEach(() => cleanup());

describe("exportFileName", () => {
  it("names the PNG after the match video and the frame time, ASCII only", () => {
    expect(exportFileName("Na Fianna v Boden (final).mp4", 3725.4)).toBe("Na Fianna v Boden (final) 1-02-05 telestration.png");
    expect(exportFileName("Seán Ó Dúill.mov", 61)).toBe("Sean O Duill 01-01 telestration.png");
    expect(exportFileName("日本.mp4", 5)).toMatch(/telestration\.png$/);
  });
});

describe("TelestrationOverlay", () => {
  it("pauses the player, reads one frame, and never moves the playback position", () => {
    const v = video(); render(<TelestrationOverlay video={v} sourceId={SRC} sourceName="final.mp4" onClose={vi.fn()} />);
    expect(v.pause).toHaveBeenCalled(); expect(v.currentTime).toBe(12.5);
    expect(ed.opts?.fileName).toBe("final 00-12 telestration.png");
  });
  it("shows a plain-language error and a way back when the frame can't be read", () => {
    cap.fail = "This frame isn't ready yet."; const onClose = vi.fn(); render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="final.mp4" onClose={onClose} />);
    expect(screen.getByTestId("telestration-error").textContent).toContain("isn't ready yet");
    fireEvent.click(screen.getByRole("button", { name: "Back to the video" })); expect(onClose).toHaveBeenCalled();
  });
  it("closes straight away when nothing was changed", () => {
    const onClose = vi.fn(); render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => ed.opts!.onRequestClose!()); expect(onClose).toHaveBeenCalledTimes(1); expect(ed.destroyed).toBeGreaterThan(0); expect(screen.queryByTestId("telestration-confirm")).toBeNull();
  });
  it("asks before closing with unsaved annotations; Keep editing stays; nothing is lost", () => {
    ed.dirty = true; const onClose = vi.fn(); render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => ed.opts!.onRequestClose!()); expect(screen.getByTestId("telestration-confirm")).toBeTruthy(); expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("tele-keep-editing")); expect(screen.queryByTestId("telestration-confirm")).toBeNull(); expect(onClose).not.toHaveBeenCalled(); expect(ed.destroyed).toBe(0);
  });
  it("Export PNG first opens the export preview instead of closing", () => {
    ed.dirty = true; render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-export-first")); expect(ed.exports).toBe(1); expect(screen.queryByTestId("telestration-confirm")).toBeNull();
  });
  it("Keep draft closes and the same frame restores it next time; Discard forgets it", () => {
    ed.dirty = true; ed.doc = { plane: [], items: [{ id: "i1" }], nextId: 2 }; const onClose = vi.fn();
    const first = render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-keep-draft")); expect(onClose).toHaveBeenCalledTimes(1); first.unmount();
    render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    expect((ed.loaded as { items: unknown[] }).items).toHaveLength(1); expect(screen.getByTestId("telestration-notice").textContent).toContain("Restored");
    ed.dirty = true; act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-discard")); cleanup();
    render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />); expect(ed.loaded).toBeNull();
  });
  it("a different frame of the same video does not pick up the draft", () => {
    ed.dirty = true; ed.doc = { plane: [], items: [{ id: "i1" }], nextId: 2 }; render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />); act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-keep-draft")); cleanup();
    cap.time = 13; render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />); expect(ed.loaded).toBeNull(); cap.time = 12.5; clearDraft(draftKey(SRC, 12.5));
  });
  it("hardware/browser Back with unsaved annotations is intercepted", () => {
    ed.dirty = true; const onClose = vi.fn(); render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); }); expect(screen.getByTestId("telestration-confirm")).toBeTruthy(); expect(onClose).not.toHaveBeenCalled();
  });
  it("Back with nothing to lose just returns to the video", () => {
    const onClose = vi.fn(); render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); }); expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("guards reload and tab close only while there are unsaved annotations", () => {
    render(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    const probe = () => { const ev = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; };
    expect(probe()).toBe(false); act(() => ed.opts!.onDirtyChange!(true)); expect(probe()).toBe(true); act(() => ed.opts!.onDirtyChange!(false)); expect(probe()).toBe(false);
  });
});
