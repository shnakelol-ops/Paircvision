// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PairCreationsWorkspace from "./PairCreationsWorkspace";
import { useReportBusy, useWorkspace } from "./workspace-context";
import { tabForPath } from "./workspace-routes";
import { useEffect, useState } from "react";

let makerMounts = 0;
let clipperMounts = 0;
let setMakerBusy: (b: boolean) => void = () => undefined;
let makerActiveLog: boolean[] = [];

function FakeMaker() {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  setMakerBusy = setBusy;
  useReportBusy(busy);
  useEffect(() => { makerMounts++; }, []);
  useEffect(() => { if (ws) makerActiveLog.push(ws.active); }, [ws]);
  return (<div><input aria-label="note" value={note} onChange={(e) => setNote(e.target.value)} /><video data-testid="maker-video" /><span data-testid="embedded">{String(!!ws)}</span></div>);
}
function FakeClipper() {
  useEffect(() => { clipperMounts++; }, []);
  return (<div><video data-testid="clipper-video" /><span>clipper page</span></div>);
}

const tab = (name: string) => screen.getByRole("tab", { name });
const open = () => render(<PairCreationsWorkspace Maker={FakeMaker} Clipper={FakeClipper} />);

beforeEach(() => {
  makerMounts = 0; clipperMounts = 0; makerActiveLog = [];
  window.history.replaceState(null, "", "/internal/montage-maker");
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  HTMLMediaElement.prototype.pause = vi.fn();
});
afterEach(() => cleanup());

describe("PáircCreations workspace", () => {
  it("opens on Montage Maker by default and does not mount the Clipper until visited", () => {
    open();
    expect(tab("Creation Studio").getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("clipper page")).toBeNull();
    expect(screen.getByTestId("embedded").textContent).toBe("true");
    expect(screen.getByRole("heading", { name: "PáircCreations" })).toBeTruthy();
  });

  it("keeps the old URLs working: match-clipper opens the Clipper tab; the lab alias opens the Maker", () => {
    expect(tabForPath("/internal/match-clipper")).toBe("clipper");
    expect(tabForPath("/internal/match-clipper/")).toBe("clipper");
    expect(tabForPath("/internal/montage-maker")).toBe("maker");
    expect(tabForPath("/internal/montage-maker-lab")).toBe("maker");
    window.history.replaceState(null, "", "/internal/match-clipper");
    open();
    expect(tab("Match Clipper").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("clipper page")).toBeTruthy();
  });

  it("switches tabs without remounting either page and preserves typed state", () => {
    open();
    fireEvent.change(screen.getByLabelText("note"), { target: { value: "kickouts" } });
    fireEvent.click(tab("Match Clipper"));
    expect(window.location.pathname).toBe("/internal/match-clipper");
    expect(screen.getByTestId("pcw-pane-maker").hasAttribute("hidden")).toBe(true);
    fireEvent.click(tab("Creation Studio"));
    expect((screen.getByLabelText("note") as HTMLInputElement).value).toBe("kickouts");
    expect(window.location.pathname).toBe("/internal/montage-maker");
    expect(makerMounts).toBe(1);
    expect(clipperMounts).toBe(1);
  });

  it("keeps the tab bar visible and marks the hidden page inert", () => {
    open();
    fireEvent.click(tab("Match Clipper"));
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByTestId("pcw-pane-maker").hasAttribute("inert")).toBe(true);
    expect(screen.getByTestId("pcw-pane-maker").getAttribute("aria-hidden")).toBe("true");
  });

  it("pauses the other tab's videos and tells the hidden page it is inactive", () => {
    open();
    fireEvent.click(tab("Match Clipper"));
    const pause = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>;
    expect(pause).toHaveBeenCalled();
    expect(makerActiveLog.at(-1)).toBe(false);
    pause.mockClear();
    fireEvent.click(tab("Creation Studio"));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(makerActiveLog.at(-1)).toBe(true);
  });

  it("locks tab switching while a render or export is running, then unlocks", () => {
    open();
    act(() => setMakerBusy(true));
    expect(screen.getByTestId("pcw-lock")).toBeTruthy();
    fireEvent.click(tab("Match Clipper"));
    expect(tab("Creation Studio").getAttribute("aria-selected")).toBe("true");
    expect(window.location.pathname).toBe("/internal/montage-maker");
    act(() => setMakerBusy(false));
    expect(screen.queryByTestId("pcw-lock")).toBeNull();
    fireEvent.click(tab("Match Clipper"));
    expect(tab("Match Clipper").getAttribute("aria-selected")).toBe("true");
  });

  it("blocks the Internal link and Back-to-another-tab while an export runs", () => {
    open();
    const link = screen.getByRole("link", { name: /Internal/ });
    act(() => setMakerBusy(true));
    expect(fireEvent.click(link)).toBe(false); // locked: default prevented
    expect(link.getAttribute("aria-disabled")).toBe("true");
    act(() => setMakerBusy(false));
    fireEvent.click(tab("Match Clipper"));
    act(() => setMakerBusy(true)); // maker busy in background is not possible, but clipper busy is covered by the same flag
    window.history.replaceState(null, "", "/internal/montage-maker");
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(tab("Match Clipper").getAttribute("aria-selected")).toBe("true");
    expect(window.location.pathname).toBe("/internal/match-clipper");
  });

  it("follows Back/Forward between tabs", () => {
    open();
    fireEvent.click(tab("Match Clipper"));
    window.history.replaceState(null, "", "/internal/montage-maker");
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(tab("Creation Studio").getAttribute("aria-selected")).toBe("true");
  });

  it("has no swipe or pointer handlers on the container, and honours reduced motion", () => {
    const { container } = open();
    const root = container.querySelector(".pcw-root") as HTMLElement;
    for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>(".pcw-stage, .pcw-pane"))]) {
      for (const a of ["onpointerdown", "ontouchstart", "ontouchmove", "onpointermove", "onwheel"]) {
        expect((el as unknown as Record<string, unknown>)[a] ?? null).toBeNull();
      }
    }
    expect(container.querySelector("style")?.textContent).toMatch(/prefers-reduced-motion: reduce\) \{ \.pcw-on \{ animation: none/);
  });
});
