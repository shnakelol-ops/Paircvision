// @vitest-environment jsdom
// V1.3 Stage A: photo motion controls.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { reportText, type MakerEngine } from "./MontageMakerScreen";
import { emptyProject, intensityOf, motionOf, planTimeline, type ImageItem, type MontageProject } from "./montage-plan";
import { createPerfProbe, perfReportLines } from "./montage-perf";
import type { Capabilities, ProbedVideo, RenderRequest } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(cleanup);

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
const video: ProbedVideo = { kind: "video", width: 1, height: 1, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 8, hasAudio: false, audioCodec: null, thumbnail: null };
const engine = (reqs: RenderRequest[] = []) => ({
  probe: async () => caps, probeVideo: async () => video, probeImage: async (file: File) => ({ kind: "image", width: 1000, height: 800, thumbnail: null, file }),
  probeMusic: async () => { throw new Error("x"); }, previewFrame: async () => null, render: async (r: RenderRequest) => { reqs.push(r); throw new Error("stop"); },
  playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }), cleanup: async () => 0, takeInterruptedRun: () => null,
}) as unknown as MakerEngine;
const add = async (files: File[]) => {
  fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files } });
  await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(files.length));
};
const jpg = (n: string) => new File(["d"], n, { type: "image/jpeg" });
const mp4 = (n: string) => new File(["d"], n, { type: "video/mp4" });
const create = () => screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement;

describe("Photo motion panel", () => {
  it("offers seven camera moves, eight fun effects and three strengths; nothing moves by default; Apply is disabled with no photos", () => {
    render(<MontageMakerScreen engine={engine()} />);
    const box = screen.getByRole("group", { name: "Photo motion" });
    expect(Array.from(box.querySelectorAll("button")).map((b) => b.textContent)).toEqual([
      "Zoom in", "Zoom out", "Pan left", "Pan right", "Pan up", "Pan down", "Cinematic",
      "Bounce", "Shake", "Wobble", "Swing", "Pulse", "Spin", "Dance", "Punch-in",
      "Gentle", "Normal", "Wild", "Preview Zoom in", "Apply motion to all photos (0)", "Reset to still",
    ]);
    expect((within(box).getByRole("button", { name: "Apply motion to all photos (0)" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(box).getByTestId("motion-summary").textContent).toMatch(/Add photos/);
  });

  it("applies the chosen motion to photographs only, keeps duration, then resets them", async () => {
    const reqs: RenderRequest[] = [];
    render(<MontageMakerScreen engine={engine(reqs)} />);
    await add([jpg("a.jpg"), mp4("b.mp4"), jpg("c.jpg")]);
    const total = screen.getByTestId("total").textContent;
    expect(screen.getByTestId("motion-summary").textContent).toMatch(/0 of 2 photos moving/);
    fireEvent.click(screen.getByRole("button", { name: "Cinematic" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply motion to all photos (2)" }));
    expect(screen.getByTestId("motion-summary").textContent).toMatch(/2 of 2 photos moving/);
    expect(screen.getByTestId("total").textContent).toBe(total); // duration untouched
    await waitFor(() => expect(create().disabled).toBe(false));
    fireEvent.click(create());
    await waitFor(() => expect(reqs).toHaveLength(1));
    expect(reqs[0].project.items.map((i) => motionOf(i))).toEqual(["cinematic", "none", "cinematic"]);
    fireEvent.click(screen.getByRole("button", { name: "Reset to still" }));
    expect(screen.getByTestId("motion-summary").textContent).toMatch(/0 of 2 photos moving/);
    expect((screen.getByRole("button", { name: "Reset to still" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("lets one photograph keep its own motion, shows a preview for it, and Apply to all replaces it", async () => {
    const reqs: RenderRequest[] = [];
    render(<MontageMakerScreen engine={engine(reqs)} />);
    await add([jpg("a.jpg"), jpg("b.jpg")]);
    fireEvent.click(within(screen.getAllByTestId("item")[0]).getByText("Edit"));
    expect(screen.queryByRole("button", { name: "Preview motion" })).toBeNull(); // nothing to preview while still
    fireEvent.change(screen.getByLabelText("Photo motion", { selector: "select" }), { target: { value: "panLeft" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview motion" }));
    expect(screen.getByTestId("motion-preview")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop preview" }));
    expect(screen.queryByTestId("motion-preview")).toBeNull();
    expect(screen.getByTestId("motion-summary").textContent).toMatch(/1 of 2 photos moving/);
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply motion to all photos (2)" }));
    await waitFor(() => expect(create().disabled).toBe(false));
    fireEvent.click(create());
    await waitFor(() => expect(reqs).toHaveLength(1));
    expect(reqs[0].project.items.map((i) => motionOf(i))).toEqual(["zoomOut", "zoomOut"]);
  });

  it("the Photo Duration control still works beside it", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await add([jpg("a.jpg")]);
    fireEvent.click(screen.getByRole("button", { name: "2 s" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply to all photos (1)" }));
    expect(screen.getByTestId("total").textContent).toContain("0:02.0");
  });
});

describe("report", () => {
  it("lists each photo's motion and counts moving-photo frames separately", () => {
    const item = { id: "i", kind: "image", file: new File(["x"], "a.jpg"), caption: "", width: 1, height: 1, crop: { top: 0, bottom: 0, left: 0, right: 0 }, framing: { mode: "fit", zoom: 1, x: 0.5, y: 0.5 }, seconds: 4, motion: "zoomIn" } as ImageItem;
    const p: MontageProject = { ...emptyProject(), items: [item] };
    expect(planTimeline(p).frames).toBe(120);
    expect(reportText(null, p, null, null)).toContain("motion zoomIn");
    const probe = createPerfProbe();
    probe.frame("motion", 5, 1);
    probe.add("encodeAddMotion", 1500);
    const text = perfReportLines(probe.summary()).join("\n");
    expect(text).toMatch(/1 from moving photos/);
    expect(text).toContain("encoding moving-photo frames 1.5 s");
    probe.dispose();
  });
});

describe("Fun effects (Stage B)", () => {
  const strength = (name: string) => screen.getByRole("button", { name, hidden: false }) as HTMLButtonElement;

  it("strength buttons apply to fun effects only", () => {
    render(<MontageMakerScreen engine={engine()} />);
    expect(strength("Wild").disabled).toBe(true); // Zoom in is selected by default
    fireEvent.click(screen.getByRole("button", { name: "Bounce" }));
    expect(strength("Wild").disabled).toBe(false);
    expect(strength("Normal").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(strength("Wild"));
    expect(strength("Wild").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Cinematic" }));
    expect(strength("Wild").disabled).toBe(true);
  });

  it("applies the chosen effect and strength to every photograph, keeping duration and captions", async () => {
    const reqs: RenderRequest[] = [];
    render(<MontageMakerScreen engine={engine(reqs)} />);
    await add([jpg("a.jpg"), mp4("b.mp4"), jpg("c.jpg")]);
    const total = screen.getByTestId("total").textContent;
    fireEvent.click(screen.getByRole("button", { name: "Dance" }));
    fireEvent.click(strength("Wild"));
    fireEvent.click(screen.getByRole("button", { name: "Apply motion to all photos (2)" }));
    expect(screen.getByTestId("total").textContent).toBe(total);
    expect(screen.getByTestId("motion-summary").textContent).toMatch(/2 of 2 photos moving. Captions stay still/);
    await waitFor(() => expect(create().disabled).toBe(false));
    fireEvent.click(create());
    await waitFor(() => expect(reqs).toHaveLength(1));
    expect(reqs[0].project.items.map((i) => [motionOf(i), i.kind === "image" ? intensityOf(i) : "-"])).toEqual([["dance", "wild"], ["none", "-"], ["dance", "wild"]]);
  });

  it("each photograph can have its own effect and strength under Edit, and Reset clears both", async () => {
    const reqs: RenderRequest[] = [];
    render(<MontageMakerScreen engine={engine(reqs)} />);
    await add([jpg("a.jpg"), jpg("b.jpg")]);
    fireEvent.click(within(screen.getAllByTestId("item")[1]).getByText("Edit"));
    expect(screen.queryByLabelText("Effect strength")).toBeNull(); // only for fun effects
    fireEvent.change(screen.getByLabelText("Photo motion", { selector: "select" }), { target: { value: "spin" } });
    fireEvent.change(screen.getByLabelText("Effect strength"), { target: { value: "gentle" } });
    fireEvent.change(screen.getByLabelText("Photo motion", { selector: "select" }), { target: { value: "panUp" } });
    expect(screen.queryByLabelText("Effect strength")).toBeNull(); // camera move: strength is not used
    fireEvent.change(screen.getByLabelText("Photo motion", { selector: "select" }), { target: { value: "shake" } });
    expect((screen.getByLabelText("Effect strength") as HTMLSelectElement).value).toBe("gentle"); // remembered while switching effects
    await waitFor(() => expect(create().disabled).toBe(false));
    fireEvent.click(create());
    await waitFor(() => expect(reqs).toHaveLength(1));
    expect(reqs[0].project.items.map((i) => [motionOf(i), i.kind === "image" ? intensityOf(i) : "-"])).toEqual([["none", "normal"], ["shake", "gentle"]]);
    fireEvent.click(screen.getByRole("button", { name: "Reset to still" }));
    expect(screen.getByTestId("motion-summary").textContent).toMatch(/0 of 2 photos moving/);
  });

  it("every effect has an animated preview, with or without photos", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    const names = ["Zoom in", "Zoom out", "Pan left", "Pan right", "Pan up", "Pan down", "Cinematic", "Bounce", "Shake", "Wobble", "Swing", "Pulse", "Spin", "Dance", "Punch-in"];
    for (const n of names) {
      fireEvent.click(screen.getByRole("button", { name: n }));
      fireEvent.click(screen.getByRole("button", { name: `Preview ${n}` }));
      expect(screen.getByTestId("motion-preview")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Stop preview" }));
      expect(screen.queryByTestId("motion-preview")).toBeNull();
    }
    await add([jpg("a.jpg")]);
    fireEvent.click(screen.getByRole("button", { name: "Preview Punch-in" }));
    expect(screen.getByTestId("motion-preview")).toBeTruthy();
  });

  it("the report lists the effect and its strength", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await add([jpg("a.jpg")]);
    fireEvent.click(screen.getByRole("button", { name: "Wobble" }));
    fireEvent.click(strength("Wild"));
    fireEvent.click(screen.getByRole("button", { name: "Apply motion to all photos (1)" }));
    expect(document.querySelector("pre")!.textContent).toContain("motion wobble (wild)");
  });
});
