// @vitest-environment jsdom
// P0 (V1.2 patch): a gallery file that becomes unreadable must name the file, keep the whole project, and let
// the owner replace just that file and retry.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MontageMakerScreen, { reportText, type MakerEngine } from "./MontageMakerScreen";
import { isSourceReadFailure, mixAudio, MontageRenderError, sourceReadMessage, type Capabilities, type ProbedVideo, type RenderRequest, type RenderResult } from "./montage-render";
import { emptyProject, planTimeline, type MediaItem, type MontageProject, type VideoItem } from "./montage-plan";
import { SourceReadError } from "../internal-match-clipper/file-source";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const caps: Capabilities = {
  webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true },
  avcPortraitHardware: true, aacNative: true, userAgent: "test", deviceMemoryGb: 8, cores: 8,
};
const failure = { name: "NotReadableError", message: "The requested file could not be read", start: 0, end: 524288, retried: true };
const probed = (end = 12): ProbedVideo => ({ kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: end, hasAudio: true, audioCodec: "aac", thumbnail: null });

describe("source read failures", () => {
  it("recognises a refused read however it arrives, and names the file in plain words", () => {
    expect(isSourceReadFailure(new SourceReadError(failure))).toBe(true);
    expect(isSourceReadFailure(new DOMException("x", "NotReadableError"))).toBe(true);
    expect(isSourceReadFailure(new Error("NotReadableError: boom"))).toBe(true);
    expect(isSourceReadFailure(new Error("something else"))).toBe(false);
    expect(isSourceReadFailure(new Error("x"), { reads: 0, bytes: 0, failure })).toBe(true);
    const msg = sourceReadMessage("IMG_0042.mp4", { reads: 0, bytes: 0, failure });
    expect(msg).toContain("IMG_0042.mp4");
    expect(msg).toContain("Your project is kept");
    expect(msg).toContain("Replace just this file");
    expect(msg).not.toContain("SourceReadError");
  });

  it("mixAudio names the unreadable video and its item instead of a bare SourceReadError", async () => {
    class Ctx {
      destination = {};
      createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
      createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {} }; }
      createBuffer() { return {}; }
      createBufferSource() { return { connect() {}, start() {} }; }
      async startRendering() { return {}; }
    }
    vi.stubGlobal("OfflineAudioContext", Ctx);
    const mb = {
      StreamSource: class {},
      ALL_FORMATS: [],
      Input: class { async getPrimaryAudioTrack() { return { canDecode: async () => true }; } dispose() {} },
      AudioBufferSink: class { buffers() { return { [Symbol.asyncIterator]: () => ({ next: async () => { throw new SourceReadError(failure); } }) }; } },
    };
    const item: VideoItem = {
      id: "v9", kind: "video", file: new File([new Uint8Array(8)], "IMG_0042.mp4", { type: "video/mp4" }), caption: "", width: 1080, height: 1920,
      crop: { top: 0, bottom: 0, left: 0, right: 0 }, framing: { mode: "fit", zoom: 1, x: 0.5, y: 0.5 },
      sourceStart: 0, sourceEnd: 4, trimStart: 0, trimEnd: 4, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc",
    };
    const project: MontageProject = { ...emptyProject(), items: [item] };
    const err = await mixAudio(mb as never, project, planTimeline(project), [], () => undefined, () => undefined).catch((e) => e);
    expect(err).toBeInstanceOf(MontageRenderError);
    expect(err.itemId).toBe("v9");
    expect(err.message).toContain("IMG_0042.mp4");
    expect(err.message).not.toMatch(/^SourceReadError/);
  });
});

function makeEngine(renders: ((req: RenderRequest) => Promise<RenderResult>)[], over: Partial<MakerEngine> = {}): MakerEngine & { requests: RenderRequest[] } {
  const requests: RenderRequest[] = [];
  let n = 0;
  const ok = async (req: RenderRequest): Promise<RenderResult> => ({
    blob: new Blob(["x"], { type: "video/mp4" }), timeline: planTimeline(req.project), format: req.project.format, layout: req.layout, audioIncluded: true,
    audioNotes: [], encoderConfig: "avc1", storage: "opfs", timings: { audioMs: 1, videoMs: 1, finaliseMs: 1, verifyMs: 1, totalMs: 4 }, heapPeakBytes: null,
    checks: [{ name: "H.264 video", pass: true, detail: "avc1" }],
  });
  return {
    requests,
    probe: async () => caps,
    probeVideo: async (file) => probed(file.name === "long.mp4" ? 20 : 12),
    probeImage: async (file) => ({ kind: "image", width: 1080, height: 1080, thumbnail: null, file }),
    probeMusic: async (file) => ({ duration: 95, codec: "mp3", file }),
    previewFrame: async () => null,
    render: async (req) => { requests.push(req); return (renders[n++] ?? ok)(req); },
    playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }),
    cleanup: async () => 0,
    takeInterruptedRun: () => null,
    ...over,
  };
}

const file = (name: string, type: string) => new File(["data"], name, { type });
async function add(files: File[]) {
  fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files } });
  await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(files.length));
}
const createBtn = () => screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement;

describe("export failure and retry recovery", () => {
  async function failFirst(extra: Partial<MakerEngine> = {}) {
    const e = makeEngine([
      async (req) => { throw new MontageRenderError(sourceReadMessage("b.mp4", { reads: 0, bytes: 0, failure }), "audio", false, req.project.items[1].id); },
    ], extra);
    render(<MontageMakerScreen engine={e} />);
    await add([file("a.jpg", "image/jpeg"), file("b.mp4", "video/mp4"), file("c.jpg", "image/jpeg")]);
    // Edit the project so recovery has something to preserve.
    fireEvent.click(within(screen.getAllByTestId("item")[1]).getByText("Edit"));
    fireEvent.change(screen.getByLabelText("Trim start"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Trim end"), { target: { value: "9" } });
    fireEvent.change(within(screen.getAllByTestId("item")[1]).getByLabelText("Caption"), { target: { value: "Second half" } });
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    fireEvent.click(createBtn());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("b.mp4"));
    return e;
  }

  it("shows a friendly error naming the file, marks that item, keeps every item, trim and caption", async () => {
    await failFirst();
    expect(screen.getByRole("alert").textContent).toMatch(/Your project is kept/);
    const items = screen.getAllByTestId("item");
    expect(items).toHaveLength(3);
    expect(items[1].textContent).toContain("needs replacing");
    expect(items[0].textContent).not.toContain("needs replacing");
    expect(items[1].textContent).toContain("caption");
    expect(screen.getByTestId("total").textContent).toContain("0:15.0"); // 4 s photo + 7 s trimmed video + 4 s photo
  });

  it("replaces only the failed file (same trim and caption kept), then a retry succeeds", async () => {
    const e = await failFirst();
    const before = screen.getByTestId("total").textContent;
    const box = screen.getByTestId("replace-box");
    expect(box.textContent).toContain("Replace b.mp4");
    fireEvent.change(within(box).getByLabelText("Replace b.mp4"), { target: { files: [file("b-copy.mp4", "video/mp4")] } });
    await waitFor(() => expect(screen.queryByTestId("replace-box")).toBeNull());
    expect(screen.getByText(/b-copy\.mp4 replaces b\.mp4\. Nothing else in the project changed/)).toBeTruthy();
    const items = screen.getAllByTestId("item");
    expect(items).toHaveLength(3);
    expect(items[1].textContent).toContain("b-copy.mp4");
    expect(items[1].textContent).toContain("caption");
    expect(items[1].textContent).not.toContain("needs replacing");
    expect(screen.getByTestId("total").textContent).toBe(before); // trim carried over (same length recording)
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    fireEvent.click(createBtn());
    await waitFor(() => expect(screen.getByText(/Finished MP4/)).toBeTruthy());
    expect(e.requests).toHaveLength(2);
    const second = e.requests[1].project.items;
    expect(second.map((i) => i.file.name)).toEqual(["a.jpg", "b-copy.mp4", "c.jpg"]);
    expect(second[1].caption).toBe("Second half");
    expect(second[0].file).toBe(e.requests[0].project.items[0].file); // the other files are untouched
  });

  it("starts the trim again when the replacement is a different length, and says so", async () => {
    await failFirst();
    const box = screen.getByTestId("replace-box");
    fireEvent.change(within(box).getByLabelText("Replace b.mp4"), { target: { files: [file("long.mp4", "video/mp4")] } });
    await waitFor(() => expect(screen.getByText(/different length, so its trim was reset/)).toBeTruthy());
    expect(screen.getAllByTestId("item")[1].textContent).toContain("0:20.0");
  });

  it("rejects the wrong kind of file without touching the project", async () => {
    await failFirst();
    fireEvent.change(within(screen.getByTestId("replace-box")).getByLabelText("Replace b.mp4"), { target: { files: [file("pic.jpg", "image/jpeg")] } });
    await waitFor(() => expect(screen.getByText(/pic\.jpg is not a video/)).toBeTruthy());
    expect(screen.getAllByTestId("item")[1].textContent).toContain("b.mp4");
    expect(screen.getByTestId("replace-box")).toBeTruthy();
  });

  it("keeps the failure (and the project) when the replacement cannot be read either", async () => {
    await failFirst({ probeVideo: async (f) => { if (f.name === "bad.mp4") throw new Error("bad.mp4: the phone stopped letting the page read this file. Pick it again."); return probed(); } });
    fireEvent.change(within(screen.getByTestId("replace-box")).getByLabelText("Replace b.mp4"), { target: { files: [file("bad.mp4", "video/mp4")] } });
    await waitFor(() => expect(screen.getByText(/bad\.mp4: the phone stopped letting/)).toBeTruthy());
    expect(screen.getAllByTestId("item")).toHaveLength(3);
    expect(screen.getByTestId("replace-box")).toBeTruthy();
  });

  it("a retry without replacing works too, and an ordinary failure offers no replace box", async () => {
    const e = makeEngine([async () => { throw new MontageRenderError("Out of memory", "video"); }]);
    render(<MontageMakerScreen engine={e} />);
    await add([file("a.mp4", "video/mp4")]);
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    fireEvent.click(createBtn());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Out of memory"));
    expect(screen.queryByTestId("replace-box")).toBeNull();
    expect(screen.getAllByTestId("item")).toHaveLength(1);
    fireEvent.click(createBtn());
    await waitFor(() => expect(screen.getByText(/Finished MP4/)).toBeTruthy());
  });

  it("removing the failed item clears the failure state", async () => {
    await failFirst();
    fireEvent.click(screen.getByRole("button", { name: "Remove b.mp4" }));
    expect(screen.queryByTestId("replace-box")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByTestId("item")).toHaveLength(2);
  });

  it("gives the unreadable file to the private-copy step first, and uses the copy for the project", async () => {
    const staged = new File(["data"], "a.mp4", { type: "video/mp4" });
    const stageVideo = vi.fn(async () => ({ file: staged, staged: true }));
    const e = makeEngine([], { stageVideo });
    render(<MontageMakerScreen engine={e} />);
    await add([file("a.mp4", "video/mp4")]);
    expect(stageVideo).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    fireEvent.click(createBtn());
    await waitFor(() => expect(screen.getByText(/Finished MP4/)).toBeTruthy());
    expect(e.requests[0].project.items[0].file).toBe(staged);
  });

  it("does not add a video when its read fails while making the private copy, and says which file", async () => {
    const e = makeEngine([], { stageVideo: async (f) => { throw new SourceReadError(failure); void f; } });
    render(<MontageMakerScreen engine={e} />);
    fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files: [file("gone.mp4", "video/mp4")] } });
    await waitFor(() => expect(screen.getByText(/NotReadableError/)).toBeTruthy());
    expect(screen.queryAllByTestId("item")).toHaveLength(0);
  });
});

describe("report", () => {
  it("states the source kind per video", () => {
    const p: MontageProject = { ...emptyProject(), items: [{ id: "v", kind: "video", file: new File(["x"], "a.mp4"), caption: "", width: 1, height: 1, crop: { top: 0, bottom: 0, left: 0, right: 0 }, framing: { mode: "fit", zoom: 1, x: 0.5, y: 0.5 }, sourceStart: 0, sourceEnd: 4, trimStart: 0, trimEnd: 4, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc" } as MediaItem] };
    expect(reportText(null, p, null, null)).toContain("source gallery reference");
  });
});

describe("background export behaviour", () => {
  it("tells the user to keep Creation Studio open and the screen awake, and asks for the screen wake lock again when the page returns", async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    let finish!: () => void;
    const gate = new Promise<void>((r) => { finish = r; });
    const e = makeEngine([async (req) => { await gate; return { blob: new Blob(["x"]), timeline: planTimeline(req.project), format: req.project.format, layout: req.layout, audioIncluded: true, audioNotes: [], encoderConfig: "avc1", storage: "opfs", timings: { audioMs: 1, videoMs: 1, finaliseMs: 1, verifyMs: 1, totalMs: 4 }, heapPeakBytes: null, checks: [{ name: "H.264 video", pass: true, detail: "avc1" }] } as RenderResult; }]);
    render(<MontageMakerScreen engine={e} />);
    await add([file("a.mp4", "video/mp4")]);
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    fireEvent.click(createBtn());
    await waitFor(() => expect(screen.getByTestId("keep-open")).toBeTruthy());
    expect(screen.getByTestId("keep-open").textContent).toMatch(/Keep Creation Studio open and your screen awake/);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    // The browser drops the lock while hidden; coming back asks again.
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    finish();
    await waitFor(() => expect(screen.getByText(/Finished MP4/)).toBeTruthy());
    expect(release).toHaveBeenCalled();
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 20));
    expect(request).toHaveBeenCalledTimes(2); // no listener left after the export
    expect(screen.queryByTestId("keep-open")).toBeNull();
    expect(screen.getByText(/screen wake lock held/)).toBeTruthy();
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: undefined });
  });
});
