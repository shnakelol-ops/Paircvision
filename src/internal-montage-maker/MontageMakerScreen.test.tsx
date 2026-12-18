// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MontageMakerScreen, { chooseLayout, type MakerEngine } from "./MontageMakerScreen";
import type { Capabilities, RenderRequest, RenderResult } from "./montage-render";
import { planTimeline } from "./montage-plan";

const caps = (over: Partial<Capabilities> = {}): Capabilities => ({
  webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true },
  avcPortraitHardware: true, aacNative: true, userAgent: "test", deviceMemoryGb: 8, cores: 8, ...over,
});

const copies = new WeakMap<File, File>();
/** Stands in for the engine's in-memory snapshot of a picked file. */
function inMemory(picked: File): File {
  const copy = new File([picked], picked.name, { type: picked.type });
  copies.set(copy, picked);
  return copy;
}

function engine(over: Partial<MakerEngine> = {}): MakerEngine & { requests: RenderRequest[] } {
  const requests: RenderRequest[] = [];
  return {
    requests,
    probe: async () => caps(),
    probeVideo: async () => ({ kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 12, hasAudio: true, audioCodec: "aac", thumbnail: null }),
    probeImage: async (file) => ({ kind: "image", width: 1080, height: 2340, thumbnail: null, file: inMemory(file) }),
    probeMusic: async (file) => ({ duration: 95, codec: "mp3", file: inMemory(file) }),
    previewFrame: async () => null,
    render: async (req) => {
      requests.push(req);
      const timeline = planTimeline(req.project);
      return {
        blob: new Blob(["x"], { type: "video/mp4" }), timeline, format: req.project.format, layout: req.layout, audioIncluded: req.withAudio,
        audioNotes: ["Original sound kept for 1 video at 100%."], encoderConfig: "avc1", storage: "opfs",
        timings: { audioMs: 1, videoMs: 1, finaliseMs: 1, verifyMs: 1, totalMs: 4 }, heapPeakBytes: null,
        checks: [{ name: "H.264 video", pass: true, detail: "avc1" }],
      } satisfies RenderResult;
    },
    playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }),
    cleanup: async () => 0,
    takeInterruptedRun: () => null,
    ...over,
  };
}

/** Sections other than Media start collapsed; open one the way a coach does. */
const openSection = (title: string) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${title}`) }));
const f = (name: string, type: string) => new File(["data"], name, { type });

async function addMedia(files: File[]) {
  fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files } });
  await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(files.length));
}

afterEach(cleanup);

if (typeof URL.createObjectURL !== "function") {
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
}

if (typeof window !== "undefined" && typeof window.PointerEvent !== "function") {
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  window.PointerEvent = TestPointerEvent as unknown as typeof PointerEvent;
}

describe("MontageMakerScreen", () => {
  it("adds mixed media in pick order, reorders, removes and totals the duration", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await addMedia([f("slate.mp4", "video/mp4"), f("stats.jpg", "image/jpeg"), f("note.png", "image/png")]);
    expect(screen.getByTestId("total").textContent).toContain("0:20.0");
    fireEvent.click(screen.getByLabelText("Move note.png up"));
    expect(screen.getAllByTestId("item").map((li) => li.textContent?.match(/\d\. (\S+?\.(?:mp4|jpg|png))/)?.[1])).toEqual(["slate.mp4", "note.png", "stats.jpg"]);
    fireEvent.click(screen.getByLabelText("Remove slate.mp4"));
    expect(screen.getAllByTestId("item")).toHaveLength(2);
    expect(screen.getByTestId("total").textContent).toContain("0:08.0");
  });

  it("keeps a long video whole while editing, shows how far over the limit it is, and lets the trim bring it back", async () => {
    const e = engine({ probeVideo: async () => ({ kind: "video", width: 1080, height: 1920, rotation: 90, codec: "avc", sourceStart: 0, sourceEnd: 300, hasAudio: false, audioCodec: null, thumbnail: null }) });
    render(<MontageMakerScreen engine={e} />);
    await addMedia([f("match.mp4", "video/mp4")]);
    expect(screen.getByTestId("total").textContent).toContain("5:00.0");
    expect(screen.getByTestId("duration-status").textContent).toContain("3:00.0 over");
    expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.change(screen.getByLabelText("Trim start"), { target: { value: "190" } });
    expect(screen.getByTestId("total").textContent).toContain("1:50.0");
    expect(screen.getByTestId("duration-status").textContent).toContain("0:10.0 left");
    expect(screen.getByText("This video has no sound.")).toBeTruthy();
  });

  it("frames items with Fit, Fill, Custom drag/pinch/zoom, edge crop and Reset, and sends it to the renderer", async () => {
    const e = engine({ probeVideo: async () => ({ kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 10, hasAudio: true, audioCodec: "aac", thumbnail: null }) });
    render(<MontageMakerScreen engine={e} />);
    await addMedia([f("wide.mp4", "video/mp4"), f("shot.jpg", "image/jpeg")]);
    const [vid, img] = screen.getAllByTestId("item");
    fireEvent.click(within(vid).getByText("Edit"));
    const frame = within(vid).getByTestId("framing-preview");
    const media = within(vid).getByTestId("framing-media");
    expect(within(vid).getByRole("button", { name: "Fit" }).getAttribute("aria-pressed")).toBe("true");
    expect(frame.style.aspectRatio).toBe("1080 / 1920");
    expect(parseFloat(media.style.width)).toBeCloseTo(100);
    expect(parseFloat(media.style.height)).toBeLessThan(40);
    expect(frame.querySelector("canvas")).toBeTruthy();

    fireEvent.click(within(vid).getByRole("button", { name: "Fill" }));
    expect(parseFloat(media.style.height)).toBeCloseTo(100, 0);
    expect(parseFloat(media.style.width)).toBeGreaterThan(300);
    expect(vid.textContent).toContain("· Fill");

    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 100, clientY: 200 });
    fireEvent.pointerUp(frame, { pointerId: 1 });
    expect(within(vid).getByRole("button", { name: "Custom" }).getAttribute("aria-pressed")).toBe("true");
    expect(parseFloat(media.style.left)).toBeLessThan(-100);
    const leftAfterDrag = parseFloat(media.style.left);

    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(frame, { pointerId: 2, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(frame, { pointerId: 2, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(frame, { pointerId: 1 });
    fireEvent.pointerUp(frame, { pointerId: 2 });
    expect(within(vid).getByText(/^Zoom \d+%/).textContent).toMatch(/Zoom (6\d\d|5[5-9]\d)%/);
    expect(parseFloat(media.style.left)).not.toBe(leftAfterDrag);

    fireEvent.change(within(vid).getByLabelText("Zoom"), { target: { value: "150" } });
    fireEvent.click(within(vid).getByLabelText("Crop edges (remove bars or margins)"));
    fireEvent.change(within(vid).getByLabelText("Crop top"), { target: { value: "10" } });

    fireEvent.click(within(img).getByText("Edit"));
    fireEvent.click(within(img).getByRole("button", { name: "Fill" }));
    fireEvent.click(within(img).getByRole("button", { name: "Reset framing" }));
    expect(within(img).getByRole("button", { name: "Fit" }).getAttribute("aria-pressed")).toBe("true");
    expect((within(img).getByRole("button", { name: "Reset framing" }) as HTMLButtonElement).disabled).toBe(true);

    openSection("Format and Background");
    fireEvent.click(screen.getByRole("button", { name: "Landscape 16:9" }));
    fireEvent.click(within(vid).getByText("Edit"));
    expect(within(vid).getByTestId("framing-preview").style.aspectRatio).toBe("1920 / 1080");
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await screen.findByText(/Finished MP4 — checked/);
    const [v, i] = e.requests[0].project.items;
    expect(v.framing).toMatchObject({ mode: "custom", zoom: 1.5 });
    expect(v.crop.top).toBeCloseTo(0.1);
    expect(i.framing).toEqual({ mode: "fit", zoom: 1, x: 0.5, y: 0.5 });
    expect(i.crop).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });

    fireEvent.click(within(vid).getByRole("button", { name: "Reset framing" }));
    expect(within(vid).queryByLabelText("Crop top")).toBeNull();
    expect(within(vid).getByRole("button", { name: "Fit" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("renders with titles, square format, music and muted video sound", async () => {
    const e = engine();
    render(<MontageMakerScreen engine={e} />);
    await addMedia([f("slate.mp4", "video/mp4"), f("stats.jpg", "image/jpeg")]);
    fireEvent.click(screen.getByLabelText("Opening title", { selector: "input[type=checkbox]" }) ?? screen.getByText("Opening title"));
    fireEvent.change(screen.getByLabelText("Opening title text"), { target: { value: "Kickout plan" } });
    openSection("Format and Background");
    fireEvent.click(screen.getByRole("button", { name: "Square 1:1" }));
    fireEvent.change(screen.getByLabelText("Add music"), { target: { files: [f("song.mp3", "audio/mpeg")] } });
    await screen.findByText(/song\.mp3/);
    fireEvent.change(screen.getByLabelText("Music start"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Music volume"), { target: { value: "40" } });
    fireEvent.click(screen.getByText("Mute all videos"));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await screen.findByText(/Finished MP4 — checked/);
    const req = e.requests[0];
    expect(req.project.format).toBe("square");
    expect(req.layout).toBe("native");
    expect(req.withAudio).toBe(true);
    expect(req.project.opening).toMatchObject({ enabled: true, text: "Kickout plan" });
    expect(req.project.audio.music).toMatchObject({ start: 30, loop: false });
    expect(req.project.audio.musicVolume).toBeCloseTo(0.4);
    expect(req.project.items[0]).toMatchObject({ kind: "video", keepAudio: false });
    expect(screen.getByRole("button", { name: "Save MP4" })).toBeTruthy();
  });

  it("sets one caption style with live preview and sends it to the renderer", async () => {
    const e = engine();
    render(<MontageMakerScreen engine={e} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("PáircCreations");
    await addMedia([f("stats.jpg", "image/jpeg")]);
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Kickout plan" } });
    const pick = (group: string, name: string) => {
      const btn = within(screen.getByRole("group", { name: group })).getByRole("button", { name });
      fireEvent.click(btn);
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    };
    openSection("Captions");
    expect(within(screen.getByRole("group", { name: "Caption style" })).getByRole("button", { name: "Standard" }).getAttribute("aria-pressed")).toBe("true");
    for (const name of ["Sports Bold", "Analysis Banner", "PáircVision Signature"]) pick("Caption style", name);
    pick("Caption size", "Large");
    pick("Caption position", "Top");
    pick("Caption colour", "White & Green");
    expect(screen.getByRole("img", { name: "Caption preview" }).tagName).toBe("CANVAS");
    expect(screen.getByText(/Showing your first caption/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await screen.findByText(/Finished MP4 — checked/);
    expect(e.requests[0].project.captionStyle).toEqual({ preset: "signature", size: "large", position: "top", colour: "whiteGreen" });
    expect(e.requests[0].project.items[0].caption).toBe("Kickout plan");
  });

  it("previews the music from the chosen start and stops on change, removal and Create", async () => {
    const calls: { start: number; volume: number; seconds: number }[] = [];
    let stops = 0;
    const e = engine({
      playMusic: async (music, audio, seconds) => {
        calls.push({ start: music.start, volume: audio.musicVolume, seconds });
        return { stop: () => { stops++; }, ended: new Promise<void>(() => undefined) };
      },
    });
    render(<MontageMakerScreen engine={e} />);
    await addMedia([f("a.jpg", "image/jpeg")]);
    fireEvent.change(screen.getByLabelText("Add music"), { target: { files: [f("song.mp3", "audio/mpeg")] } });
    await screen.findByText(/song\.mp3/);
    fireEvent.change(screen.getByLabelText("Music start"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Music volume"), { target: { value: "40" } });
    openSection("Sound");
    fireEvent.click(screen.getByRole("button", { name: "▶ Play preview" }));
    await screen.findByRole("button", { name: "■ Stop preview" });
    expect(calls[0].start).toBe(30);
    expect(calls[0].volume).toBeCloseTo(0.4);
    expect(Number(screen.getByTestId("total").textContent?.match(/(\d+):(\d+\.\d)/)?.slice(1).reduce((m, x, k) => (k ? m + Number(x) : Number(x) * 60), 0))).toBeCloseTo(calls[0].seconds);
    expect(screen.getByRole("status").textContent).toContain("Playing from 0:30");

    fireEvent.change(screen.getByLabelText("Music start"), { target: { value: "40" } });
    expect(stops).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "▶ Play preview" }));
    await screen.findByRole("button", { name: "■ Stop preview" });
    expect(calls[1].start).toBe(40);
    fireEvent.click(screen.getByRole("button", { name: "■ Stop preview" }));
    expect(stops).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: "▶ Play preview" }));
    await screen.findByRole("button", { name: "■ Stop preview" });
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    expect(stops).toBe(3);
    await screen.findByText(/Finished MP4 — checked/);

    fireEvent.click(screen.getByRole("button", { name: "▶ Play preview" }));
    await screen.findByRole("button", { name: "■ Stop preview" });
    fireEvent.click(screen.getByLabelText("Remove music"));
    expect(stops).toBe(4);
    expect(screen.queryByRole("button", { name: /preview$/ })).toBeNull();
  });

  it("stops the music preview when the screen closes", async () => {
    let stops = 0;
    const e = engine({ playMusic: async () => ({ stop: () => { stops++; }, ended: new Promise<void>(() => undefined) }) });
    const view = render(<MontageMakerScreen engine={e} />);
    await addMedia([f("a.jpg", "image/jpeg")]);
    fireEvent.change(screen.getByLabelText("Add music"), { target: { files: [f("song.mp3", "audio/mpeg")] } });
    await screen.findByText(/song\.mp3/);
    openSection("Sound");
    await waitFor(() => expect((screen.getByRole("button", { name: "▶ Play preview" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "▶ Play preview" }));
    await screen.findByRole("button", { name: "■ Stop preview" });
    view.unmount();
    expect(stops).toBe(1);
  });

  it("blocks Create until problems are fixed and shows them", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(true);
    await addMedia([f("a.jpg", "image/jpeg")]);
    fireEvent.click(screen.getByText("Closing title"));
    fireEvent.change(screen.getByLabelText("Closing title text"), { target: { value: "" } });
    expect(screen.getByText("Type the closing title, or turn it off.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("exports images and music from the copies taken at import, on every export", async () => {
    const e = engine();
    render(<MontageMakerScreen engine={e} />);
    const picked = [f("60999.jpg", "image/jpeg"), f("slate.mp4", "video/mp4"), f("60951.jpg", "image/jpeg"), f("screen.png", "image/png")];
    await addMedia(picked);
    const song = f("song.mp3", "audio/mpeg");
    fireEvent.change(screen.getByLabelText("Add music"), { target: { files: [song] } });
    await screen.findByText(/song\.mp3/);
    for (const run of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
      await screen.findByText(/Finished MP4 — checked/);
      expect(e.requests).toHaveLength(run);
    }
    for (const req of e.requests) {
      const images = req.project.items.filter((i) => i.kind === "image");
      expect(images.map((i) => i.file.name)).toEqual(["60999.jpg", "60951.jpg", "screen.png"]);
      for (const img of images) {
        expect(picked).not.toContain(img.file);
        expect(picked).toContain(copies.get(img.file));
      }
      expect(req.project.items.find((i) => i.kind === "video")?.file).toBe(picked[1]);
      expect(req.project.audio.music?.file).not.toBe(song);
      expect(copies.get(req.project.audio.music!.file)).toBe(song);
    }
    expect(e.requests[1].project.items[0].file).toBe(e.requests[0].project.items[0].file);
  });

  it("cancels a render and allows a retry", async () => {
    let calls = 0;
    const e = engine({
      render: (req, _p, signal) => {
        calls++;
        if (calls === 1) return new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("Cancelled."), { cancelled: true }))));
        return engine().render(req, () => undefined, signal);
      },
    });
    render(<MontageMakerScreen engine={e} />);
    await addMedia([f("a.jpg", "image/jpeg")]);
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Cancelled");
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await screen.findByText(/Finished MP4 — checked/);
    expect(calls).toBe(2);
  });

  it("reports probe errors, interrupted runs and missing AAC", async () => {
    const e = engine({
      probe: async () => caps({ aacNative: false }),
      probeVideo: async () => { throw new Error("bad.mov: this phone cannot decode hevc video."); },
      takeInterruptedRun: () => 123,
    });
    render(<MontageMakerScreen engine={e} />);
    expect(screen.getByText(/last render was stopped/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [f("bad.mov", "video/quicktime")] } });
    expect(await screen.findByText(/cannot decode hevc/)).toBeTruthy();
    expect(await screen.findByText(/no AAC encoder/)).toBeTruthy();
    const diag = await screen.findByTestId("capabilities");
    expect(within(diag).getByText(/AAC encoder \(native\): no/)).toBeTruthy();
  });
});

describe("chooseLayout", () => {
  it("uses native, falls back to rotated for portrait only", () => {
    expect(chooseLayout("portrait", caps())).toBe("native");
    expect(chooseLayout("portrait", caps({ avc: { portrait: false, square: true, landscape: true } }))).toBe("rotated");
    expect(chooseLayout("square", caps({ avc: { portrait: true, square: false, landscape: true } }))).toBeNull();
    expect(chooseLayout("portrait", null)).toBeNull();
  });
});
