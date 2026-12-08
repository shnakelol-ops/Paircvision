// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchAnalysisPreview, type MatchAnalysisRenderers } from "../pro-tagger/dashboard/MatchAnalysisPreview";
import { kickoutFilename, mapFilename } from "../pro-tagger/dashboard/matchMapRenderer";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { ftFixtureMatch, htFixtureMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";

const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });
function renderers(over: Partial<Record<string, (v: never) => Promise<File>>> = {}) {
  return {
    dashboard: vi.fn(over.dashboard ?? (async (v: { period: string }) => png(`dash-${v.period}.png`))),
    scoring: vi.fn(over.scoring ?? (async (v: never) => png(mapFilename(v, "scoring")))),
    turnovers: vi.fn(over.turnovers ?? (async (v: never) => png(mapFilename(v, "turnovers")))),
    kickouts: vi.fn(over.kickouts ?? (async (v: never) => png(kickoutFilename(v)))),
    outcomes: vi.fn(over.outcomes ?? (async (v: { filename: string }) => png(v.filename))),
  };
}
const asR = (r: ReturnType<typeof renderers>) => r as unknown as Partial<MatchAnalysisRenderers>;
const total = (r: ReturnType<typeof renderers>) => Object.values(r).reduce((n, f) => n + f.mock.calls.length, 0);
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
const packBtn = (n: number) => screen.getByRole("button", { name: `Share Match Analysis Pack (${n})` });
const sheet = () => within(screen.getByRole("dialog", { name: "Match Analysis Pack" }));

function mount(r: ReturnType<typeof renderers>, match = ftFixtureMatch()) {
  return render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(match)} onClose={() => {}} renderers={asR(r)} />);
}

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
  delete (navigator as unknown as Record<string, unknown>).canShare;
  delete (navigator as unknown as Record<string, unknown>).share;
});
afterEach(() => cleanup());

describe("Match Analysis Pack in the viewer", () => {
  it("sits beside Share or Save Image and shows the count for the selected scope", async () => {
    mount(renderers());
    expect(screen.getByRole("button", { name: "Share or Save Image" })).toBeTruthy();
    expect(packBtn(13)).toBeTruthy();
    await click(within(screen.getByRole("group", { name: "Half" })).getByRole("button", { name: "HT" }));
    expect(packBtn(11)).toBeTruthy();
  });

  it("renders nothing for the pack until Prepare is tapped; then makes the 13 Full-Time graphics once each, one at a time", async () => {
    const r = renderers();
    mount(r);
    await screen.findByAltText(/FT Dashboard/);
    const before = total(r);
    await click(packBtn(13));
    expect(total(r)).toBe(before); // opening the sheet renders nothing
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    expect(r.dashboard).toHaveBeenCalledTimes(1); // reused from the already-shown page
    expect(r.scoring).toHaveBeenCalledTimes(2);
    expect(r.turnovers).toHaveBeenCalledTimes(2);
    expect(r.kickouts).toHaveBeenCalledTimes(4); // both teams, both halves
    expect(r.outcomes).toHaveBeenCalledTimes(4);
    expect(sheet().getByText("13 of 13 images ready.")).toBeTruthy();
  });

  it("shares all 13 in one native share when supported, with the scope in the title", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    const r = renderers();
    mount(r);
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    await click(sheet().getByRole("button", { name: "Share 13 images" }));
    expect(share).toHaveBeenCalledTimes(1);
    const arg = (share.mock.calls[0] as unknown[])[0] as { files: File[]; title: string };
    expect(arg.files).toHaveLength(13);
    expect(new Set(arg.files.map((f) => f.name)).size).toBe(13);
    expect(arg.title).toMatch(/· Full-Time · Match Analysis Pack$/);
  });

  it("offers groups when the platform refuses the whole set, and keeps going group by group", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: (d: { files: File[] }) => d.files.length <= 5, share });
    mount(renderers());
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    await click(sheet().getByRole("button", { name: "Share 13 images" }));
    await flush();
    expect(((share.mock.calls[0] as unknown[])[0] as { files: File[] }).files).toHaveLength(5);
    await click(sheet().getByRole("button", { name: "Share group 2 of 3" }));
    await flush();
    await click(sheet().getByRole("button", { name: "Share group 3 of 3" }));
    expect(((share.mock.calls[2] as unknown[])[0] as { files: File[] }).files).toHaveLength(3);
  });

  it("without native multi-share the primary action is Download all, and each image can be saved on its own", async () => {
    mount(renderers());
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    expect(sheet().getByRole("button", { name: "Download all 13 images" })).toBeTruthy();
    expect(sheet().getAllByRole("button", { name: "Save" })).toHaveLength(13);
  });

  it("a failed graphic is named, the pack is not called complete, and Retry renders only that one", async () => {
    let fail = true;
    const r = renderers({ turnovers: async (v: never) => { if (fail && (v as { team: { role: string } }).team.role === "AWAY") throw new Error("canvas lost"); return png(mapFilename(v, "turnovers")); } });
    mount(r);
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    expect(sheet().getByText(/Incomplete pack: 12 of 13 ready, 1 failed/)).toBeTruthy();
    expect(sheet().getByText(/Turnover Map · .* — canvas lost/)).toBeTruthy();
    expect(sheet().queryByText(/13 of 13/)).toBeNull();
    const calls = total(r);
    fail = false;
    await click(sheet().getByRole("button", { name: "Retry 1 failed" }));
    await flush();
    expect(total(r) - calls).toBe(1);
    expect(sheet().getByText("13 of 13 images ready.")).toBeTruthy();
  });

  it("cancel stops after the current image and says the pack is not complete; resume finishes only the rest", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const r = renderers({ scoring: async (v: never) => { await gate; return png(mapFilename(v, "scoring")); } });
    mount(r);
    await screen.findByAltText(/FT Dashboard/);
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    await click(sheet().getByRole("button", { name: "Cancel" }));
    expect(sheet().getByText(/Cancelling after this image/)).toBeTruthy();
    await act(async () => { release(); await new Promise((x) => setTimeout(x, 30)); });
    expect(sheet().getByText(/Cancelled: 2 of 13 ready\. This is not a complete pack\./)).toBeTruthy();
    expect(r.turnovers).not.toHaveBeenCalled();
    await click(sheet().getByRole("button", { name: /Prepare the remaining 11/ }));
    await flush();
    expect(sheet().getByText("13 of 13 images ready.")).toBeTruthy();
    expect(r.scoring).toHaveBeenCalledTimes(2); // the first scoring image was kept, not redone
  });

  it("repeated taps do not start a second run", async () => {
    const r = renderers();
    mount(r);
    await click(packBtn(13));
    const prepare = sheet().getByRole("button", { name: "Prepare 13 images" });
    await act(async () => { fireEvent.click(prepare); fireEvent.click(prepare); fireEvent.click(prepare); await new Promise((x) => setTimeout(x, 40)); });
    expect(r.scoring).toHaveBeenCalledTimes(2);
    expect(r.kickouts).toHaveBeenCalledTimes(4);
  });

  it("a Half-Time pack is its own 11 images and is not mixed with the Full-Time one", async () => {
    const r = renderers();
    mount(r);
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    await click(sheet().getByRole("button", { name: "Close" }));
    await click(within(screen.getByRole("group", { name: "Half" })).getByRole("button", { name: "HT" }));
    await click(packBtn(11));
    expect(sheet().getByRole("button", { name: "Prepare 11 images" })).toBeTruthy();
    expect(sheet().queryByText(/13 of 13/)).toBeNull();
    await click(sheet().getByRole("button", { name: "Prepare 11 images" }));
    await flush();
    expect(sheet().getByText("11 of 11 images ready.")).toBeTruthy();
    // second-half kickout graphics were made once (Full-Time pack) and never for Half-Time
    expect(r.kickouts).toHaveBeenCalledTimes(4 + 0 + 0); // HT reuses the cached 1st-half kickout pages
  });

  it("closing the viewer mid-preparation stops generation and leaves no errors", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const r = renderers({ scoring: async (v: never) => { await gate; return png(mapFilename(v, "scoring")); } });
    const view = mount(r);
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    view.unmount();
    await act(async () => { release(); await new Promise((x) => setTimeout(x, 30)); });
    expect(r.turnovers).not.toHaveBeenCalled();
    expect(r.kickouts).not.toHaveBeenCalled();
  });

  it("Half-Time-only match: the pack is 11", async () => {
    mount(renderers(), htFixtureMatch());
    expect(packBtn(11)).toBeTruthy();
  });
});

describe("Match Analysis Pack diagnostics (?perf=1)", () => {
  it("records pack timing, per-image timing, cache state and totals; nothing when perf is off", async () => {
    const { perfReport, perfEntries } = await import("../pro-tagger/dashboard/matchAnalysisPerf");
    mount(renderers());
    await click(packBtn(13));
    await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
    await flush();
    expect(perfEntries().some((e) => e.label.startsWith("pack"))).toBe(false); // off by default
    cleanup();
    window.history.replaceState(null, "", "/?perf=1");
    try {
      mount(renderers());
      await click(packBtn(13));
      await click(sheet().getByRole("button", { name: "Prepare 13 images" }));
      await flush();
      const report = perfReport();
      expect(report).toContain("pack: start (FT, 13 images");
      expect(report).toMatch(/pack image 13\/13/);
      expect(report).toMatch(/pack: READY — 13\/13 ready, 0 failed/);
      expect(report).toMatch(/heap /);
      expect(report).not.toMatch(/Ballylanders|Galbally/);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });
});
