// @vitest-environment jsdom
/**
 * Saved Matches (Event Stats) — layout contract and behaviour.
 *
 * P0 regression: on phones the cards were squashed (flex-shrink on an
 * overflow:hidden card in a scrolling flex column), clipping Review / Repair
 * locations / Delete and the metadata. jsdom has no layout engine, so this file
 * pins the style contract that prevents it and the behaviour of every control;
 * ProTaggerSavedMatchesScreen.browser.test.ts proves the real geometry.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProTaggerSavedMatchesScreen, SAVED_MATCH_NARROW_MAX_PX } from "./ProTaggerSavedMatchesScreen";
import { PRO_TAGGER_MATCHES_STORAGE_KEY, type ProTaggerSavedMatch } from "./pro-tagger-storage";

export function makeSavedMatch(i: number, home = "Ballyboden", away = "Na Fianna"): ProTaggerSavedMatch {
  return {
    id: `saved-${i}`,
    createdAt: Date.UTC(2026, 5, 1) + i * 86_400_000,
    homeTeamName: home,
    awayTeamName: away,
    venue: "Home ground",
    sport: "gaelic",
    matchType: "championship",
    halfDurationMinutes: 30,
    scorelineSnapshot: `${i}-12 (${i + 12}) v 0-09 (9)`,
    eventCount: 0,
    events: [],
    homeSquad: {},
    awaySquad: {},
    homeSquadLiveState: [],
    awaySquadLiveState: [],
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600, firstHalfAttackingDirection: "right" },
  } as unknown as ProTaggerSavedMatch;
}

const LONG_HOME = "St Vincents Dublin Senior Football Club Incorporated";
const matches = [
  makeSavedMatch(1),
  makeSavedMatch(2, LONG_HOME, "Na Fianna GAA Club Dublin"),
  makeSavedMatch(3, "Thomas Davis", "Kilmacud Crokes"),
];

function seed() {
  window.localStorage.setItem(PRO_TAGGER_MATCHES_STORAGE_KEY, JSON.stringify(matches));
}

beforeEach(() => { window.localStorage.clear(); seed(); });
afterEach(() => { cleanup(); window.localStorage.clear(); vi.restoreAllMocks(); });

function setup() {
  const onOpen = vi.fn();
  const onReview = vi.fn();
  render(<ProTaggerSavedMatchesScreen onOpen={onOpen} onReview={onReview} onBack={() => {}} />);
  return { onOpen, onReview, cards: screen.getAllByTestId("saved-match-card") };
}

describe("Saved Matches layout contract", () => {
  it("cards never shrink below their content (the clipping root cause)", () => {
    const { cards } = setup();
    expect(cards).toHaveLength(3);
    for (const card of cards) expect(card.style.flexShrink).toBe("0");
    // …and no card has a fixed or capped height.
    for (const card of cards) {
      expect(card.style.height).toBe("");
      expect(card.style.maxHeight).toBe("");
    }
  });

  it("the match text column can shrink and wraps long names and metadata", () => {
    const { cards } = setup();
    const main = within(cards[1]!).getByTestId("saved-match-open");
    expect(parseInt(main.style.minWidth, 10)).toBe(0);
    const name = within(main).getByText(LONG_HOME);
    expect(name.style.overflowWrap).toBe("break-word");
    expect(name.style.maxWidth).toBe("100%");
    expect((name.parentElement as HTMLElement).style.flexWrap).toBe("wrap");
  });

  it("every card renders Review, Repair locations and Delete with comfortable touch targets", () => {
    const { cards } = setup();
    for (const card of cards) {
      const review = within(card).getByRole("button", { name: "Review match" });
      const repair = within(card).getByRole("button", { name: "Repair mirrored Event Stats locations" });
      const del = within(card).getByRole("button", { name: "Delete match" });
      for (const b of [review, repair, del]) expect(parseInt(b.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
      expect(parseInt(del.style.minWidth, 10)).toBeGreaterThanOrEqual(44);
    }
  });

  it("stacks the action buttons below the match info at 320px and under", () => {
    setup();
    expect(SAVED_MATCH_NARROW_MAX_PX).toBe(320);
    const css = Array.from(document.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n");
    expect(css).toMatch(/@media \(max-width: 320px\)/);
    expect(css).toMatch(/\.ptsm-card\s*{\s*flex-direction:\s*column/);
    expect(css).toMatch(/\.ptsm-actions\s*{[^}]*flex-direction:\s*row/);
  });
});

describe("Saved Matches behaviour is unchanged", () => {
  it("Review opens exactly the match on that card", () => {
    const { cards, onReview, onOpen } = setup();
    fireEvent.click(within(cards[1]!).getByRole("button", { name: "Review match" }));
    expect(onReview).toHaveBeenCalledTimes(1);
    expect(onReview.mock.calls[0]![0].id).toBe("saved-2");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("tapping a card opens that match", () => {
    const { cards, onOpen, onReview } = setup();
    fireEvent.click(within(cards[2]!).getByTestId("saved-match-open"));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0]![0].id).toBe("saved-3");
    expect(onReview).not.toHaveBeenCalled();
  });

  it("Delete asks for confirmation, Cancel keeps the match, Delete removes only that match", () => {
    const { cards } = setup();
    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Delete match" }));
    fireEvent.click(within(screen.getAllByTestId("saved-match-card")[0]!).getByRole("button", { name: "Cancel" }));
    expect(screen.getAllByTestId("saved-match-card")).toHaveLength(3);
    fireEvent.click(within(screen.getAllByTestId("saved-match-card")[0]!).getByRole("button", { name: "Delete match" }));
    fireEvent.click(within(screen.getAllByTestId("saved-match-card")[0]!).getByRole("button", { name: "Delete" }));
    const left = JSON.parse(window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY)!) as ProTaggerSavedMatch[];
    expect(left.map((m) => m.id)).toEqual(["saved-2", "saved-3"]);
  });

  it("rendering and reviewing never write to saved-match storage", () => {
    const before = window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY);
    const { cards } = setup();
    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Review match" }));
    expect(window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY)).toBe(before);
  });
});
