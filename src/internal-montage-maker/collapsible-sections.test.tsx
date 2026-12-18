// @vitest-environment jsdom
// V1.1: collapsible Montage Maker sections.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MontageMakerScreen, { type MakerEngine } from "./MontageMakerScreen";
import type { Capabilities, ProbedVideo } from "./montage-render";

if (typeof URL.createObjectURL !== "function") {
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
}
afterEach(cleanup);

const caps: Capabilities = {
  webCodecs: true, offlineAudio: true, opfs: true, avc: { portrait: true, square: true, landscape: true },
  avcPortraitHardware: true, aacNative: true, userAgent: "test", deviceMemoryGb: 8, cores: 8,
};
const video: ProbedVideo = { kind: "video", width: 1920, height: 1080, rotation: 0, codec: "avc", sourceStart: 0, sourceEnd: 12, hasAudio: true, audioCodec: "aac", thumbnail: null };
function engine(over: Partial<MakerEngine> = {}): MakerEngine {
  return {
    probe: async () => caps, probeVideo: async () => video,
    probeImage: async (file) => ({ kind: "image", width: 1080, height: 1080, thumbnail: null, file }),
    probeMusic: async (file) => ({ duration: 95, codec: "mp3", file }),
    previewFrame: async () => null, render: async () => { throw new Error("not used"); },
    playMusic: async () => ({ stop: () => undefined, ended: new Promise<void>(() => undefined) }),
    cleanup: async () => 0, takeInterruptedRun: () => null, ...over,
  } as MakerEngine;
}
const head = (title: string) => screen.getByRole("button", { name: new RegExp(`^${title}`) });
const body = (id: string) => document.getElementById(`card-body-${id}`) as HTMLElement;

describe("collapsible Montage Maker sections", () => {
  it("opens Media by default; Titles, Captions, Format and Background, Sound start closed with summaries", () => {
    render(<MontageMakerScreen engine={engine()} />);
    expect(head("Media").getAttribute("aria-expanded")).toBe("true");
    for (const [t, id] of [["Titles", "titles"], ["Captions", "captions"], ["Format and Background", "format"], ["Sound", "sound"]] as const) {
      expect(head(t).getAttribute("aria-expanded")).toBe("false");
      expect(body(id).hasAttribute("hidden")).toBe(true);
    }
    expect(head("Titles").textContent).toContain("Opening off · Closing off");
    expect(head("Captions").textContent).toMatch(/Standard · medium · bottom/);
    expect(head("Format and Background").textContent).toMatch(/Portrait.*background/);
    expect(head("Sound").textContent).toContain("No music");
  });

  it("keeps settings when a section is collapsed and reopened, and the summary follows the settings", () => {
    render(<MontageMakerScreen engine={engine()} />);
    fireEvent.click(head("Titles"));
    fireEvent.click(screen.getByLabelText("Opening title"));
    fireEvent.change(screen.getByLabelText("Opening title text"), { target: { value: "Kickout plan" } });
    fireEvent.click(head("Titles")); // collapse
    expect(body("titles").hasAttribute("hidden")).toBe(true);
    expect(head("Titles").textContent).toContain("Opening on");
    fireEvent.click(head("Titles"));
    expect((screen.getByLabelText("Opening title text") as HTMLInputElement).value).toBe("Kickout plan");
  });

  it("does not lose media or interrupt a running export when Media is collapsed", async () => {
    let ended = false;
    render(<MontageMakerScreen engine={engine({ render: (_r, onProgress, signal) => { onProgress({ phase: "video", fraction: 0.3 }); return new Promise((_res, rej) => signal.addEventListener("abort", () => { ended = true; rej({ message: "x", cancelled: true }); })); } })} />);
    const input = screen.getByLabelText("Add videos and images") as HTMLInputElement;
    await act(async () => { fireEvent.change(input, { target: { files: [new File(["d"], "a.mp4", { type: "video/mp4" })] } }); });
    await waitFor(() => expect((screen.getByRole("button", { name: "Create MP4" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create MP4" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy());
    fireEvent.click(head("Media"));
    fireEvent.click(head("Sound"));
    fireEvent.click(head("Media"));
    expect(ended).toBe(false);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getAllByTestId("item")).toHaveLength(1);
    expect(head("Media").textContent).toMatch(/1 item/);
  });

  it("keeps a way to reach Create MP4 from the sticky bar", () => {
    render(<MontageMakerScreen engine={engine()} />);
    const jump = screen.getByRole("link", { name: /Jump to Create MP4/ });
    expect(jump.getAttribute("href")).toBe("#create-mp4");
    expect(document.getElementById("create-mp4")).toBeTruthy();
  });
});
