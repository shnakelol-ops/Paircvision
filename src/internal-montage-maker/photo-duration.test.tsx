// @vitest-environment jsdom
// V1.2 Stage A: global photo duration.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import { applyPhotoDuration, emptyProject, parsePhotoSeconds, photoDurationPreview, planTimeline, type MediaItem, type MontageProject } from "./montage-plan";
import type { Capabilities, ProbedVideo, RenderRequest } from "./montage-render";

if (typeof URL.createObjectURL !== "function") { URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); }
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/internal/montage-maker"); });

const img = (i: number, seconds = 4): MediaItem => ({ id: `i${i}`, kind: "image", file: new File(["x"], `p${i}.jpg`), caption: `cap${i}`, width: 10, height: 10, seconds } as unknown as MediaItem);
const vid = (i: number): MediaItem => ({ id: `v${i}`, kind: "video", file: new File(["x"], `v${i}.mp4`), caption: "", width: 10, height: 10, sourceStart: 0, sourceEnd: 20, trimStart: 2, trimEnd: 9, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc" } as unknown as MediaItem);
const project = (items: MediaItem[]): MontageProject => ({ ...emptyProject(), items });

describe("photo duration (pure)", () => {
  it("previews without changing, and applies only to photographs", () => {
    const p = project([img(1), vid(1), img(2, 8), vid(2)]);
    const before = JSON.stringify(p.items.map((i) => ({ ...i, file: undefined })));
    expect(photoDurationPreview(p, 2)).toEqual({ photos: 2, totalAfter: 7 + 7 + 2 + 2 });
    expect(JSON.stringify(p.items.map((i) => ({ ...i, file: undefined })))).toBe(before);
    const q = applyPhotoDuration(p, 2);
    expect(q.items.map((i) => i.kind === "image" ? i.seconds : "v")).toEqual([2, "v", 2, "v"]);
    expect(q.items.map((i) => i.id)).toEqual(["i1", "v1", "i2", "v2"]); // order
    expect(q.items[1]).toBe(p.items[1]); // videos untouched (same object: trims, audio)
    expect(q.items[0]).toMatchObject({ caption: "cap1" });
    expect(planTimeline(q).seconds).toBe(18);
  });
  it("parses custom durations", () => {
    expect(parsePhotoSeconds("2.5")).toBe(2.5);
    expect(parsePhotoSeconds("2,5")).toBe(2.5);
    expect(parsePhotoSeconds("0.3")).toBeNull();
    expect(parsePhotoSeconds("31")).toBeNull();
    expect(parsePhotoSeconds("abc")).toBeNull();
    expect(parsePhotoSeconds("")).toBeNull();
  });
});

const caps: Capabilities = { webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true }, avcPortraitHardware: true, aacNative: true, userAgent: "t", deviceMemoryGb: 8, cores: 8 };
const video: ProbedVideo = { kind: "video", width: 1, height: 1, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 8, hasAudio: false, audioCodec: null, thumbnail: null };
const engine = (reqs: RenderRequest[] = []) => ({
  probe: async () => caps, probeVideo: async () => video, probeImage: async (file: File) => ({ kind: "image", width: 1, height: 1, thumbnail: null, file }),
  probeMusic: async () => { throw new Error("x"); }, previewFrame: async () => null, render: async (r: RenderRequest) => { reqs.push(r); throw new Error("stop"); },
  playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }), cleanup: async () => 0, takeInterruptedRun: () => null,
}) as unknown as MakerEngine;
const add = async (files: File[], n: number) => {
  fireEvent.change(screen.getByLabelText("Add videos and images"), { target: { files } });
  await waitFor(() => expect(screen.getAllByTestId("item")).toHaveLength(n));
};
const jpg = (n: string) => new File(["d"], n, { type: "image/jpeg" });
const mp4 = (n: string) => new File(["d"], n, { type: "video/mp4" });

describe("Photo Duration control", () => {
  it("lives in Media, with presets 1–5 s and Custom, and the Apply button shows how many photos", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    const box = screen.getByRole("group", { name: "Photo duration" });
    expect(Array.from(box.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["1 s", "2 s", "3 s", "4 s", "5 s", "Custom duration", "Apply to all photos (0)"]);
    expect((screen.getByRole("button", { name: "Apply to all photos (0)" }) as HTMLButtonElement).disabled).toBe(true);
    await add([jpg("a.jpg"), mp4("b.mp4"), jpg("c.jpg")], 3);
    expect(screen.getByRole("button", { name: "Apply to all photos (2)" })).toBeTruthy();
  });

  it("shows the resulting total before applying, then updates every photo and nothing else", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await add([jpg("a.jpg"), mp4("b.mp4"), jpg("c.jpg")], 3); // 4 + 8 + 4 = 16 s
    expect(screen.getByTestId("total").textContent).toContain("0:16.0");
    fireEvent.click(screen.getByRole("button", { name: "2 s" }));
    expect(screen.getByTestId("photo-total").textContent).toBe("With 2 s each the project would be 0:12.0.");
    expect(screen.getByTestId("total").textContent).toContain("0:16.0"); // not applied yet
    fireEvent.click(screen.getByRole("button", { name: "Apply to all photos (2)" }));
    expect(screen.getByTestId("total").textContent).toContain("0:12.0");
    expect(screen.getAllByTestId("item").map((li) => li.textContent).join("|")).toMatch(/a\.jpg.*b\.mp4.*c\.jpg/);
  });

  it("uses the chosen duration for photos imported later, and keeps per-photo exceptions", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    fireEvent.click(screen.getByRole("button", { name: "3 s" }));
    await add([jpg("a.jpg")], 1);
    expect(screen.getByTestId("total").textContent).toContain("0:03.0");
    fireEvent.click(screen.getByRole("button", { name: "Custom duration" }));
    fireEvent.change(screen.getByLabelText("Custom photo duration"), { target: { value: "2.5" } });
    await add([jpg("b.jpg")], 2);
    expect(screen.getByTestId("total").textContent).toContain("0:05.5");
    fireEvent.click(screen.getAllByRole("button", { name: /^Edit/ })[0]);
    fireEvent.change(screen.getByLabelText("Image duration"), { target: { value: "8" } });
    expect(screen.getByTestId("total").textContent).toContain("0:10.5");
    fireEvent.click(screen.getByRole("button", { name: "1 s" })); // choosing a preset alone changes nothing existing
    expect(screen.getByTestId("total").textContent).toContain("0:10.5");
  });

  it("refuses, with a clear message and no change, when the result would pass the limit", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await add(Array.from({ length: 29 }, (_, i) => jpg(`p${i}.jpg`)), 29); // 29 x 4 = 116 s of 120
    fireEvent.click(screen.getByRole("button", { name: "5 s" })); // would be 145 s
    expect(screen.getByTestId("photo-total").textContent).toMatch(/over the 2:00\.0 limit.*Nothing was changed/);
    const apply = screen.getByRole("button", { name: "Apply to all photos (29)" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.click(apply);
    expect(screen.getByTestId("total").textContent).toContain("1:56.0");
    expect(screen.getAllByTestId("item")).toHaveLength(29);
  });

  it("rejects an invalid custom duration", async () => {
    render(<MontageMakerScreen engine={engine()} />);
    await add([jpg("a.jpg")], 1);
    fireEvent.click(screen.getByRole("button", { name: "Custom duration" }));
    fireEvent.change(screen.getByLabelText("Custom photo duration"), { target: { value: "99" } });
    expect(screen.getByRole("alert").textContent).toMatch(/0\.5 to 30/);
    expect((screen.getByRole("button", { name: "Apply to all photos (1)" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
