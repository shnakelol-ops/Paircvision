// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as rtlRender, screen, act } from "@testing-library/react";

const ed = vi.hoisted(() => ({ dirty: false, doc: { plane: [], items: [] as unknown[], nextId: 1 }, destroyed: 0, exports: 0, opts: null as null | { onRequestClose?: () => void; onDirtyChange?: (d: boolean) => void; fileName?: string }, loaded: null as unknown }));
vi.mock("./editor/editor", () => ({
  mountTelestrationEditor: (_h: HTMLElement, opts: typeof ed.opts) => { ed.opts = opts; return { loadFrame: (_c: unknown, d: unknown) => { ed.loaded = d; return { width: 640, height: 360, scaled: false, sourceWidth: 640, sourceHeight: 360 }; }, getDoc: () => JSON.parse(JSON.stringify(ed.doc)), isDirty: () => ed.dirty, markSaved: () => { ed.dirty = false; }, requestExport: () => { ed.exports++; }, exportBlob: async () => new Blob(), destroy: () => { ed.destroyed++; } }; },
}));
const cap = vi.hoisted(() => ({ fail: null as null | string, failures: 0, calls: 0, time: 12.5, blank: false, seenTime: [] as (number | undefined)[] }));
vi.mock("./frame-capture", async (orig) => { const real = await orig<typeof import("./frame-capture")>(); return { ...real, captureFrameReliably: async (_v: unknown, o: { time?: number }) => { cap.calls++; cap.seenTime.push(o.time); if (cap.fail || cap.failures > 0) { cap.failures--; throw new real.FrameCaptureError("blank-frame", cap.fail ?? "The phone returned an empty picture."); } return { canvas: document.createElement("canvas"), time: cap.time, width: 640, height: 360, looksBlank: false }; } }; });

import TelestrationOverlay, { exportFileName } from "./TelestrationOverlay";
import { clearDraft, draftKey } from "./drafts";

const mount = async (el: React.ReactElement) => { const r = rtlRender(el); await act(async () => { await new Promise((res) => setTimeout(res, 0)); }); return r; };
function video() { const v = document.createElement("video"); v.pause = vi.fn(); let t = 12.5; Object.defineProperty(v, "currentTime", { get: () => t, set: (x: number) => { t = x; } }); return v; }
const SRC = "final.mp4:100";

beforeEach(() => { ed.opts = null; ed.dirty = false; ed.doc = { plane: [], items: [], nextId: 1 }; ed.destroyed = 0; ed.exports = 0; ed.loaded = null; cap.fail = null; cap.failures = 0; cap.calls = 0; cap.seenTime = []; cap.blank = false; clearDraft(draftKey(SRC, 12.5)); window.history.replaceState(null, "", "/internal/match-clipper"); });
afterEach(() => cleanup());

describe("exportFileName", () => {
  it("names the PNG after the match video and the frame time, ASCII only", async () => {
    expect(exportFileName("Na Fianna v Boden (final).mp4", 3725.4)).toBe("Na Fianna v Boden (final) 1-02-05 telestration.png");
    expect(exportFileName("Seán Ó Dúill.mov", 61)).toBe("Sean O Duill 01-01 telestration.png");
    expect(exportFileName("日本.mp4", 5)).toMatch(/telestration\.png$/);
  });
});

describe("TelestrationOverlay", () => {
  it("reads one frame at the paused moment, and never moves the playback position", async () => {
    const v = video(); await mount(<TelestrationOverlay video={v} sourceId={SRC} sourceName="final.mp4" onClose={vi.fn()} />);
    expect(cap.seenTime).toEqual([12.5]); expect(v.currentTime).toBe(12.5);   // capture (which pauses) is asked for the paused moment
    expect(ed.opts?.fileName).toBe("final 00-12 telestration.png");
  });
  it("shows a plain-language error and a way back when the frame can't be read", async () => {
    cap.fail = "This frame isn't ready yet."; const onClose = vi.fn(); await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="final.mp4" onClose={onClose} />);
    expect(screen.getByTestId("telestration-error").textContent).toContain("isn't ready yet"); expect(ed.opts).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to the video" })); expect(onClose).toHaveBeenCalled();
  });
  it("closes straight away when nothing was changed", async () => {
    const onClose = vi.fn(); await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => ed.opts!.onRequestClose!()); expect(onClose).toHaveBeenCalledTimes(1); expect(ed.destroyed).toBeGreaterThan(0); expect(screen.queryByTestId("telestration-confirm")).toBeNull();
  });
  it("asks before closing with unsaved annotations; Keep editing stays; nothing is lost", async () => {
    ed.dirty = true; const onClose = vi.fn(); await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => ed.opts!.onRequestClose!()); expect(screen.getByTestId("telestration-confirm")).toBeTruthy(); expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("tele-keep-editing")); expect(screen.queryByTestId("telestration-confirm")).toBeNull(); expect(onClose).not.toHaveBeenCalled(); expect(ed.destroyed).toBe(0);
  });
  it("Export PNG first opens the export preview instead of closing", async () => {
    ed.dirty = true; await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-export-first")); expect(ed.exports).toBe(1); expect(screen.queryByTestId("telestration-confirm")).toBeNull();
  });
  it("Keep draft closes and the same frame restores it next time; Discard forgets it", async () => {
    ed.dirty = true; ed.doc = { plane: [], items: [{ id: "i1" }], nextId: 2 }; const onClose = vi.fn();
    const first = await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-keep-draft")); expect(onClose).toHaveBeenCalledTimes(1); first.unmount(); ed.dirty = false; await new Promise((r) => setTimeout(r, 30));   // let the async history.back() popstate land before the next mount
    await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    expect((ed.loaded as { items: unknown[] }).items).toHaveLength(1); expect(screen.getByTestId("telestration-notice").textContent).toContain("Restored");
    ed.dirty = true; act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-discard")); cleanup();
    await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />); expect(ed.loaded).toBeNull();
  });
  it("a different frame of the same video does not pick up the draft", async () => {
    ed.dirty = true; ed.doc = { plane: [], items: [{ id: "i1" }], nextId: 2 }; await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />); act(() => ed.opts!.onRequestClose!()); fireEvent.click(screen.getByTestId("tele-keep-draft")); cleanup();
    cap.time = 13; await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />); expect(ed.loaded).toBeNull(); cap.time = 12.5; clearDraft(draftKey(SRC, 12.5));
  });
  it("hardware/browser Back with unsaved annotations is intercepted", async () => {
    ed.dirty = true; const onClose = vi.fn(); await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); }); expect(screen.getByTestId("telestration-confirm")).toBeTruthy(); expect(onClose).not.toHaveBeenCalled();
  });
  it("Back with nothing to lose just returns to the video", async () => {
    const onClose = vi.fn(); await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); }); expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("guards reload and tab close only while there are unsaved annotations", async () => {
    await mount(<TelestrationOverlay video={video()} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    const probe = () => { const ev = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; };
    expect(probe()).toBe(false); act(() => ed.opts!.onDirtyChange!(true)); expect(probe()).toBe(true); act(() => ed.opts!.onDirtyChange!(false)); expect(probe()).toBe(false);
  });

  it("a failed capture never opens the editor; Try again retries at the original timestamp and then opens it", async () => {
    cap.failures = 1; const v = video(); await mount(<TelestrationOverlay video={v} sourceId={SRC} sourceName="f.mp4" onClose={vi.fn()} />);
    expect(ed.opts).toBeNull(); expect(screen.getByTestId("telestration-error")).toBeTruthy(); expect(screen.getByTestId("tele-retry")).toBeTruthy();
    v.currentTime = 99;                                              // even if recovery moved the player, the retry targets the moment first paused at
    await act(async () => { fireEvent.click(screen.getByTestId("tele-retry")); await new Promise((r) => setTimeout(r, 0)); });
    expect(cap.calls).toBe(2); expect(cap.seenTime).toEqual([12.5, 12.5]); expect(ed.opts).not.toBeNull(); expect(screen.queryByTestId("telestration-error")).toBeNull();
  });
  it("offers Copy diagnostics on failure and Back leaves the player where it was", async () => {
    const write = vi.fn(async () => undefined); Object.assign(navigator, { clipboard: { writeText: write } });
    cap.fail = "x"; const onClose = vi.fn(); const v = video(); await mount(<TelestrationOverlay video={v} sourceId={SRC} sourceName="f.mp4" onClose={onClose} />);
    await act(async () => { fireEvent.click(screen.getByTestId("tele-copy-diagnostics")); });
    expect(write).toHaveBeenCalledTimes(1); expect(String((write.mock.calls as unknown[][])[0]![0])).toContain("telestration capture diagnostics");
    fireEvent.click(screen.getByTestId("tele-back")); expect(onClose).toHaveBeenCalledTimes(1); expect(v.currentTime).toBe(12.5);
  });
});
