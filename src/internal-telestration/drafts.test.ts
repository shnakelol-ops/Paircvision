import { describe, expect, it } from "vitest";
import { clearDraft, draftCount, draftKey, loadDraft, saveDraft } from "./drafts";
import type { Doc } from "./engine/types";

const doc = (n: number): Doc => ({ plane: [[0, 0], [1, 0], [1, 1], [0, 1]], items: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, type: "ring", space: "screen", color: "#fff", p: [0.5, 0.5] })), nextId: n + 1 });

describe("telestration drafts", () => {
  it("keys by video and frame time to the millisecond", () => {
    expect(draftKey("match.mp4:100", 12.3456)).toBe("match.mp4:100@12.346");
    expect(draftKey("a", 1)).not.toBe(draftKey("a", 1.001));
    expect(draftKey("a", 1)).not.toBe(draftKey("b", 1));
  });
  it("stores independent copies, so later edits never leak into a kept draft", () => {
    const d = doc(1); saveDraft("k", d); d.items.push(doc(1).items[0]);
    const back = loadDraft("k")!; expect(back.items).toHaveLength(1); back.items.length = 0;
    expect(loadDraft("k")!.items).toHaveLength(1);
  });
  it("returns null for an unknown frame and forgets on clear", () => {
    expect(loadDraft("none")).toBeNull();
    saveDraft("x", doc(2)); expect(draftCount()).toBeGreaterThan(0); clearDraft("x"); expect(loadDraft("x")).toBeNull();
  });
});
