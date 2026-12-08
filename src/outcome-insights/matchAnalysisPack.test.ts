import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { MAX_NATIVE_SHARE_FILES, canShareNatively, downloadAllFiles, shareImageFiles } from "../features/shared/multiImageShare";
import { analysisPageJob, type MatchAnalysisRenderers } from "../pro-tagger/dashboard/MatchAnalysisPreview";
import { buildPackPlan, packCounts, packSize, runPackPreparation, type PackEntry, type PackJob } from "../pro-tagger/dashboard/matchAnalysisPack";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { HT_FIXTURE, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";

const events = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/events-only-fulltime.json", import.meta.url)), "utf8"));
const SPORTS = ["gaelic", "ladies_football", "hurling", "camogie"] as const;
const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });

function source(sport: (typeof SPORTS)[number]) {
  return mapSourceFromSavedMatch(savedMatch({ events: events.events, sport, restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600, firstHalfAttackingDirection: HT_FIXTURE.firstHalfAttackingDirection } as never }));
}

describe("pack plan", () => {
  it("is 11 graphics at Half-Time and 13 at Full-Time, in every sport", () => {
    for (const sport of SPORTS) {
      const s = source(sport);
      expect(buildPackPlan(s, "HT")).toHaveLength(11);
      expect(buildPackPlan(s, "FT")).toHaveLength(13);
    }
    expect([packSize("HT"), packSize("FT")]).toEqual([11, 13]);
  });

  it("bundles: Match Analysis is 7 (HT) / 9 (FT), Match Outcomes is 4, Download All is 11 / 13; bundles partition the full pack", () => {
    for (const sport of SPORTS) {
      const s = source(sport);
      for (const [scope, a] of [["HT", 7], ["FT", 9]] as const) {
        const analysis = buildPackPlan(s, scope, "analysis");
        const outcomes = buildPackPlan(s, scope, "outcomes");
        const all = buildPackPlan(s, scope, "all");
        expect([analysis.length, outcomes.length, all.length]).toEqual([a, 4, a + 4]);
        expect([...analysis, ...outcomes].map((i) => i.id)).toEqual(all.map((i) => i.id));
        expect(analysis.every((i) => i.page !== "outcomes")).toBe(true);
        expect(outcomes.every((i) => i.page === "outcomes")).toBe(true);
        expect([packSize(scope, "analysis"), packSize(scope, "outcomes"), packSize(scope, "all")]).toEqual([a, 4, a + 4]);
      }
    }
  });

  it("contains exactly the approved graphics; Full-Time adds the second-half Kickout/Puckout Analysis for both teams", () => {
    const ids = (sc: "HT" | "FT") => buildPackPlan(source("gaelic"), sc).map((i) => i.id);
    expect(ids("HT")).toEqual(["dashboard", "scoring-FOR", "scoring-OPP", "turnovers-FOR", "turnovers-OPP", "kickouts-1H-FOR", "kickouts-1H-OPP", "outcomes-scores", "outcomes-kickouts", "outcomes-turnovers", "outcomes-frees"]);
    expect(ids("FT")).toEqual(["dashboard", "scoring-FOR", "scoring-OPP", "turnovers-FOR", "turnovers-OPP", "kickouts-1H-FOR", "kickouts-1H-OPP", "kickouts-2H-FOR", "kickouts-2H-OPP", "outcomes-scores", "outcomes-kickouts", "outcomes-turnovers", "outcomes-frees"]);
  });

  it("uses Puckout wording for hurling and camogie and names the team on every map", () => {
    for (const sport of ["hurling", "camogie"] as const) {
      const labels = buildPackPlan(source(sport), "FT").map((i) => i.label).join(" | ");
      expect(labels).toContain("Puckout Analysis");
      expect(labels).toContain("Puckout Outcomes");
      expect(labels).not.toMatch(/kickout/i);
    }
    const labels = buildPackPlan(source("gaelic"), "FT").map((i) => i.label);
    expect(labels.filter((l) => l.startsWith("Scoring Map"))).toEqual([`Scoring Map · ${source("gaelic").homeTeamName}`, `Scoring Map · ${source("gaelic").awayTeamName}`]);
  });

  it("every graphic has a distinct cache key and filename, and they match the single-page jobs", () => {
    const r = {} as MatchAnalysisRenderers;
    for (const sport of SPORTS) for (const scope of ["HT", "FT"] as const) {
      const s = source(sport);
      const jobs = buildPackPlan(s, scope).map((i) => analysisPageJob(s, i.page, scope, i.side, r, undefined, i.half, i.outcome));
      expect(new Set(jobs.map((j) => j.key)).size).toBe(jobs.length);
      expect(new Set(jobs.map((j) => j.filename)).size).toBe(jobs.length);
    }
    const s = source("gaelic");
    expect(analysisPageJob(s, "dashboard", "FT", "FOR", r).key).toBe(analysisPageJob(s, "dashboard", "FT", "FOR", r, undefined, "1H", "scores").key);
  });
});

function entriesFor(n: number): { entries: PackEntry[]; jobs: PackJob[]; rendered: string[] } {
  const rendered: string[] = [];
  const jobs: PackJob[] = Array.from({ length: n }, (_, i) => ({ key: `k${i}`, filename: `f${i}.png`, render: async () => { rendered.push(`k${i}`); return png(`f${i}.png`); } }));
  const entries: PackEntry[] = jobs.map((j, i) => ({ item: { id: `i${i}`, label: `L${i}`, page: "dashboard", side: "FOR", half: "1H", outcome: "scores" }, key: j.key, filename: j.filename, status: "pending" }));
  return { entries, jobs, rendered };
}
const baseHooks = (store = new Map<string, File>()) => ({
  get: (k: string) => store.get(k), put: (k: string, f: File) => { if (store.has(k)) return store.get(k)!; store.set(k, f); return f; },
  isCancelled: () => false, isDisposed: () => false, onUpdate: () => {},
});

describe("pack runner", () => {
  it("renders strictly one at a time, in order", async () => {
    const { entries, jobs } = entriesFor(5);
    let active = 0, peak = 0;
    jobs.forEach((j) => { const r = j.render; j.render = async () => { active++; peak = Math.max(peak, active); await new Promise((x) => setTimeout(x, 2)); const f = await r(); active--; return f; }; });
    expect(await runPackPreparation(entries, jobs, baseHooks())).toBe("done");
    expect(peak).toBe(1);
    expect(packCounts(entries)).toEqual({ ready: 5, failed: 0, total: 5 });
  });

  it("reuses cached graphics without rendering them again", async () => {
    const { entries, jobs, rendered } = entriesFor(4);
    const store = new Map<string, File>([["k1", png("f1.png")], ["k3", png("f3.png")]]);
    await runPackPreparation(entries, jobs, baseHooks(store));
    expect(rendered).toEqual(["k0", "k2"]);
    expect(entries.map((e) => e.fromCache)).toEqual([false, true, false, true]);
    // warm second run renders nothing
    const again = entriesFor(4);
    await runPackPreparation(again.entries, again.jobs, baseHooks(store));
    expect(again.rendered).toEqual([]);
  });

  it("marks a failed graphic as failed (never ready), keeps going, and retries only the failures", async () => {
    const { entries, jobs, rendered } = entriesFor(4);
    let fail = true;
    const orig = jobs[2].render;
    jobs[2].render = async () => { if (fail) throw new Error("canvas lost"); return orig(); };
    const store = new Map<string, File>();
    await runPackPreparation(entries, jobs, baseHooks(store));
    expect(entries.map((e) => e.status)).toEqual(["ready", "ready", "failed", "ready"]);
    expect(entries[2].error).toBe("canvas lost");
    expect(packCounts(entries).failed).toBe(1);
    rendered.length = 0; fail = false;
    await runPackPreparation(entries, jobs, baseHooks(store));
    expect(rendered).toEqual(["k2"]);
    expect(entries.every((e) => e.status === "ready")).toBe(true);
  });

  it("rejects an empty file as a failure", async () => {
    const { entries, jobs } = entriesFor(1);
    jobs[0].render = async () => new File([], "x.png", { type: "image/png" });
    await runPackPreparation(entries, jobs, baseHooks());
    expect(entries[0].status).toBe("failed");
  });

  it("cancel stops before the next graphic; the one in progress is finished and kept; resume completes", async () => {
    const { entries, jobs, rendered } = entriesFor(5);
    let cancelled = false;
    const r1 = jobs[1].render;
    jobs[1].render = async () => { cancelled = true; return r1(); };
    const store = new Map<string, File>();
    const out = await runPackPreparation(entries, jobs, { ...baseHooks(store), isCancelled: () => cancelled });
    expect(out).toBe("cancelled");
    expect(rendered).toEqual(["k0", "k1"]);
    expect(entries.map((e) => e.status)).toEqual(["ready", "ready", "pending", "pending", "pending"]);
    cancelled = false;
    await runPackPreparation(entries, jobs, baseHooks(store));
    expect(rendered).toEqual(["k0", "k1", "k2", "k3", "k4"]);
  });

  it("when the viewer is closed mid-render nothing is stored or reported afterwards", async () => {
    const { entries, jobs } = entriesFor(3);
    let disposed = false;
    const r0 = jobs[0].render;
    jobs[0].render = async () => { disposed = true; return r0(); };
    const put = vi.fn((_k: string, f: File) => f);
    const update = vi.fn();
    const out = await runPackPreparation(entries, jobs, { ...baseHooks(), put, isDisposed: () => disposed, onUpdate: update });
    expect(out).toBe("cancelled");
    expect(put).not.toHaveBeenCalled();
    const callsAtClose = update.mock.calls.length;
    await new Promise((r) => setTimeout(r, 5));
    expect(update.mock.calls.length).toBe(callsAtClose);
  });
});

describe("multi-image sharing", () => {
  const files = Array.from({ length: 13 }, (_, i) => png(`p${i}.png`));
  const clear = () => { delete (navigator as unknown as Record<string, unknown>).canShare; delete (navigator as unknown as Record<string, unknown>).share; };

  it("calls navigator.share synchronously (inside the tap) with the exact files, and reports shared", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    const p = shareImageFiles(files.slice(0, 9), { title: "t" });
    expect(share).toHaveBeenCalledTimes(1); // before any await
    expect(share.mock.calls[0]).toEqual([{ files: files.slice(0, 9), title: "t", text: undefined }]);
    expect(await p).toEqual({ status: "shared", count: 9 });
    clear();
  });

  it("never attempts more than the conservative file ceiling unless a diagnostic bypasses it", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    expect(MAX_NATIVE_SHARE_FILES).toBe(10);
    expect(canShareNatively(files.slice(0, 10))).toBe(true);
    expect(canShareNatively(files)).toBe(false);
    expect(await shareImageFiles(files)).toMatchObject({ status: "unsupported", reason: "too-many" });
    expect(share).not.toHaveBeenCalled();
    await shareImageFiles(files, {}, { bypassLimit: true });
    expect(share).toHaveBeenCalledTimes(1);
    clear();
  });

  it("separates user cancellation from failure, and a failure carries the exact error name and message", async () => {
    Object.assign(navigator, { canShare: () => true, share: vi.fn(async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); }) });
    expect(await shareImageFiles(files.slice(0, 4))).toEqual({ status: "cancelled" });
    Object.assign(navigator, { share: vi.fn(async () => { throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }); }) });
    expect(await shareImageFiles(files.slice(0, 4))).toMatchObject({ status: "failed", errorName: "NotAllowedError", errorMessage: "Permission denied" });
    Object.assign(navigator, { share: vi.fn(() => { throw new TypeError("bad data"); }) });
    expect(await shareImageFiles(files.slice(0, 4))).toMatchObject({ status: "failed", errorName: "TypeError", errorMessage: "bad data" });
    Object.assign(navigator, { canShare: () => false });
    expect(await shareImageFiles(files.slice(0, 4))).toMatchObject({ status: "unsupported", reason: "cannot-share-files" });
    clear();
    expect(await shareImageFiles(files.slice(0, 4))).toMatchObject({ status: "unsupported", reason: "no-share" });
  });

  it("download-all starts one download per file in order, spaced out, and reports failures to start", async () => {
    const saved: string[] = [];
    const waits: number[] = [];
    const res = await downloadAllFiles(files.slice(0, 4), {
      save: async (f) => { saved.push(f.name); return f.name === "p2.png" ? { status: "failed", message: "x" } : { status: "saved" }; },
      wait: async (ms) => { waits.push(ms); },
    });
    expect(saved).toEqual(["p0.png", "p1.png", "p2.png", "p3.png"]);
    expect(waits).toEqual([600, 600, 600]);
    expect(res).toEqual({ attempted: 4, failed: ["p2.png"] });
  });
});
