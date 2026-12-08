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
const packBtn = () => screen.getByRole("button", { name: "Share Analysis Pack" });
const sheet = () => within(screen.getByRole("dialog", { name: "Analysis Pack" }));
const choose = async (name: string) => { await click(packBtn()); await click(sheet().getByRole("button", { name: new RegExp(name) })); await flush(); };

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

describe("Share Analysis Pack in the viewer", () => {
  it("sits beside Share or Save Image; its sheet offers exactly two sharing choices with counts and scope, plus Download All", async () => {
    mount(renderers());
    expect(screen.getByRole("button", { name: "Share or Save Image" })).toBeTruthy();
    await click(packBtn());
    expect(sheet().getByRole("button", { name: /Share Match Analysis.*9 graphics · Full-Time/ })).toBeTruthy();
    expect(sheet().getByRole("button", { name: /Share Match Outcomes.*4 graphics · Full-Time/ })).toBeTruthy();
    expect(sheet().getByRole("button", { name: "Download All Graphics (13)" })).toBeTruthy();
    expect(sheet().queryByText(/groups of 5/i)).toBeNull();
    expect(sheet().queryAllByRole("button", { name: "Save" })).toHaveLength(0); // no long file list
    await click(sheet().getByRole("button", { name: "Close" }));
    await click(within(screen.getByRole("group", { name: "Half" })).getByRole("button", { name: "HT" }));
    await click(packBtn());
    expect(sheet().getByRole("button", { name: /Share Match Analysis.*7 graphics · Half-Time/ })).toBeTruthy();
    expect(sheet().getByRole("button", { name: /Share Match Outcomes.*4 graphics · Half-Time/ })).toBeTruthy();
    expect(sheet().getByRole("button", { name: "Download All Graphics (11)" })).toBeTruthy();
  });

  it("renders nothing until a choice is made, and then only that bundle (9 FT analysis graphics, one at a time)", async () => {
    const r = renderers();
    mount(r);
    await screen.findByAltText(/FT Dashboard/);
    const before = total(r);
    await click(packBtn());
    expect(total(r)).toBe(before);
    await click(sheet().getByRole("button", { name: /Share Match Analysis/ }));
    await flush();
    expect(r.dashboard).toHaveBeenCalledTimes(1); // reused from the page already shown
    expect(r.scoring).toHaveBeenCalledTimes(2);
    expect(r.turnovers).toHaveBeenCalledTimes(2);
    expect(r.kickouts).toHaveBeenCalledTimes(4); // both teams, both halves
    expect(r.outcomes).not.toHaveBeenCalled(); // the other bundle was never generated
    expect(sheet().getByText(/Match Analysis · 9 graphics ready · Full-Time/)).toBeTruthy();
  });

  it("Match Outcomes generates only the 4 Outcomes graphics", async () => {
    const r = renderers();
    mount(r);
    await screen.findByAltText(/FT Dashboard/);
    await choose("Share Match Outcomes");
    expect(r.outcomes).toHaveBeenCalledTimes(4);
    expect(r.scoring).not.toHaveBeenCalled();
    expect(r.kickouts).not.toHaveBeenCalled();
    expect(sheet().getByText(/Match Outcomes · 4 graphics ready/)).toBeTruthy();
  });

  it("shares each bundle in one native share with its own title; the wording does not claim delivery", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    mount(renderers());
    await choose("Share Match Analysis");
    await click(sheet().getByRole("button", { name: "Share 9 images" }));
    await flush();
    const arg = (share.mock.calls[0] as unknown[])[0] as { files: File[]; title: string };
    expect(arg.files).toHaveLength(9);
    expect(new Set(arg.files.map((f) => f.name)).size).toBe(9);
    expect(arg.title).toMatch(/· Full-Time · Match Analysis$/);
    expect(sheet().getByText(/Passed to your share menu\. Check the app you picked/)).toBeTruthy();
    expect(sheet().queryByText(/delivered|sent successfully/i)).toBeNull();
    await click(sheet().getByRole("button", { name: "Choose another pack" }));
    await click(sheet().getByRole("button", { name: /Share Match Outcomes/ }));
    await flush();
    await click(sheet().getByRole("button", { name: "Share 4 images" }));
    expect(((share.mock.calls[1] as unknown[])[0] as { files: File[]; title: string }).files).toHaveLength(4);
    expect(((share.mock.calls[1] as unknown[])[0] as { title: string }).title).toMatch(/Match Outcomes$/);
  });

  it("a cancelled share is not an error; a failed share shows friendly wording and a download fallback only then", async () => {
    const share = vi.fn(async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); });
    Object.assign(navigator, { canShare: () => true, share });
    mount(renderers());
    await choose("Share Match Outcomes");
    await click(sheet().getByRole("button", { name: "Share 4 images" }));
    await flush();
    expect(sheet().getByText("Share cancelled. Nothing was changed.")).toBeTruthy();
    expect(sheet().queryByRole("button", { name: /Download these/ })).toBeNull();
    Object.assign(navigator, { share: vi.fn(async () => { throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }); }) });
    await click(sheet().getByRole("button", { name: "Share 4 images" }));
    await flush();
    expect(sheet().getByText("Sharing didn't open on this device. You can download the images instead.")).toBeTruthy();
    expect(sheet().queryByText(/NotAllowedError|Permission denied/)).toBeNull(); // technical error not shown to ordinary users
    expect(sheet().getByRole("button", { name: "Download these 4 graphics" })).toBeTruthy();
  });

  it("without native sharing the primary action is a download, and Save per image appears only for downloads that failed to start", async () => {
    mount(renderers());
    await choose("Share Match Outcomes");
    expect(sheet().getByRole("button", { name: "Download 4 graphics" })).toBeTruthy();
    expect(sheet().queryAllByRole("button", { name: "Save" })).toHaveLength(0);
  });

  it("Download All Graphics prepares all 13, reusing anything already made, and offers a download (never native share)", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    const r = renderers();
    mount(r);
    await choose("Share Match Outcomes");
    const outcomesCalls = r.outcomes.mock.calls.length;
    await click(sheet().getByRole("button", { name: "Choose another pack" }));
    await click(sheet().getByRole("button", { name: "Download All Graphics (13)" }));
    await flush();
    expect(r.outcomes).toHaveBeenCalledTimes(outcomesCalls); // reused from the earlier bundle
    expect(r.scoring).toHaveBeenCalledTimes(2);
    expect(sheet().getByText(/All Graphics · 13 graphics ready/)).toBeTruthy();
    expect(sheet().getByRole("button", { name: "Download 13 graphics" })).toBeTruthy();
    expect(sheet().queryByRole("button", { name: /^Share \d+ images$/ })).toBeNull();
    expect(share).not.toHaveBeenCalled();
  });

  it("a failed graphic is named, the bundle is not called complete, and Retry renders only that one", async () => {
    let fail = true;
    const r = renderers({ turnovers: async (v: never) => { if (fail && (v as { team: { role: string } }).team.role === "AWAY") throw new Error("canvas lost"); return png(mapFilename(v, "turnovers")); } });
    mount(r);
    await choose("Share Match Analysis");
    expect(sheet().getByText(/Incomplete: 8 of 9 ready, 1 failed/)).toBeTruthy();
    expect(sheet().getByText(/Turnover Map · .* — canvas lost/)).toBeTruthy();
    expect(sheet().queryByRole("button", { name: /Share \d+ images/ })).toBeNull();
    const calls = total(r);
    fail = false;
    await click(sheet().getByRole("button", { name: "Retry 1 failed" }));
    await flush();
    expect(total(r) - calls).toBe(1);
    expect(sheet().getByText(/9 graphics ready/)).toBeTruthy();
  });

  it("cancel stops after the current image and says it is not complete; resume finishes only the rest", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const r = renderers({ scoring: async (v: never) => { await gate; return png(mapFilename(v, "scoring")); } });
    mount(r);
    await screen.findByAltText(/FT Dashboard/);
    await click(packBtn());
    await click(sheet().getByRole("button", { name: /Share Match Analysis/ }));
    await flush();
    await click(sheet().getByRole("button", { name: "Cancel" }));
    expect(sheet().getByText(/Cancelling after this image/)).toBeTruthy();
    await act(async () => { release(); await new Promise((x) => setTimeout(x, 30)); });
    expect(sheet().getByText(/Cancelled: 2 of 9 ready\. This is not a complete pack\./)).toBeTruthy();
    expect(r.turnovers).not.toHaveBeenCalled();
    await click(sheet().getByRole("button", { name: /Prepare the remaining 7/ }));
    await flush();
    expect(sheet().getByText(/9 graphics ready/)).toBeTruthy();
    expect(r.scoring).toHaveBeenCalledTimes(2); // the first scoring image was kept, not redone
  });

  it("repeated taps do not start a second run", async () => {
    const r = renderers();
    mount(r);
    await click(packBtn());
    const choice = sheet().getByRole("button", { name: /Share Match Analysis/ });
    await act(async () => { fireEvent.click(choice); fireEvent.click(choice); fireEvent.click(choice); await new Promise((x) => setTimeout(x, 40)); });
    expect(r.scoring).toHaveBeenCalledTimes(2);
    expect(r.kickouts).toHaveBeenCalledTimes(4);
  });

  it("closing the viewer mid-preparation stops generation and leaves no errors", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const r = renderers({ scoring: async (v: never) => { await gate; return png(mapFilename(v, "scoring")); } });
    const view = mount(r);
    await click(packBtn());
    await click(sheet().getByRole("button", { name: /Share Match Analysis/ }));
    await flush();
    view.unmount();
    await act(async () => { release(); await new Promise((x) => setTimeout(x, 30)); });
    expect(r.turnovers).not.toHaveBeenCalled();
    expect(r.kickouts).not.toHaveBeenCalled();
  });

  it("Half-Time-only match: Match Analysis is 7 and a Half-Time bundle is never mixed with Full-Time graphics", async () => {
    const r = renderers();
    mount(r, htFixtureMatch());
    await choose("Share Match Analysis");
    expect(sheet().getByText(/Match Analysis · 7 graphics ready · Half-Time/)).toBeTruthy();
    expect(r.kickouts).toHaveBeenCalledTimes(2); // 1st half only, both teams
  });
});

describe("Match Analysis Pack diagnostics (?perf=1)", () => {
  it("records pack timing, per-image timing, cache state and totals; nothing when perf is off", async () => {
    const { perfReport, perfEntries } = await import("../pro-tagger/dashboard/matchAnalysisPerf");
    mount(renderers());
    await choose("Share Match Analysis");
    expect(perfEntries().some((e) => e.label.startsWith("pack"))).toBe(false); // off by default
    cleanup();
    window.history.replaceState(null, "", "/?perf=1");
    try {
      mount(renderers());
      await choose("Share Match Analysis");
      const report = perfReport();
      expect(report).toContain("pack: start (analysis, FT, 9 images");
      expect(report).toMatch(/pack image 9\/9/);
      expect(report).toMatch(/pack: READY \(analysis\) — 9\/9 ready, 0 failed/);
      expect(report).toMatch(/heap /);
      expect(report).not.toMatch(/Ballylanders|Galbally/);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("the 13-file native-share diagnostic exists only with ?perf=1, bypasses the guard, and records the exact error", async () => {
    const { perfReport } = await import("../pro-tagger/dashboard/matchAnalysisPerf");
    const share = vi.fn(async () => { throw Object.assign(new Error("Share too large"), { name: "NotAllowedError" }); });
    Object.assign(navigator, { canShare: () => true, share });
    const openAll = async () => { await click(packBtn()); await click(sheet().getByRole("button", { name: "Download All Graphics (13)" })); await flush(); };
    mount(renderers());
    await openAll();
    expect(sheet().queryByRole("button", { name: /Diagnostic/ })).toBeNull(); // not available to ordinary users
    cleanup();
    window.history.replaceState(null, "", "/?perf=1");
    try {
      mount(renderers());
      await openAll();
      await click(sheet().getByRole("button", { name: "Diagnostic: try native share of all 13" }));
      await flush();
      expect(share).toHaveBeenCalledTimes(1);
      expect(((share.mock.calls[0] as unknown[])[0] as { files: File[] }).files).toHaveLength(13);
      expect(perfReport()).toMatch(/pack share: FAILED \(13 files\) {2}— NotAllowedError: Share too large/);
      expect(sheet().queryByText(/NotAllowedError|Share too large/)).toBeNull(); // friendly wording on screen
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });
});
