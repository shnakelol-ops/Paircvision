// @vitest-environment jsdom
// V1.1: playback-speed controls (playback only).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PLAYBACK_SPEEDS, SpeedControl, applyPlaybackSpeed } from "./playback-speed";
import { useState } from "react";

afterEach(cleanup);

describe("playback speed", () => {
  it("offers exactly 0.25×, 0.5×, 0.75× and 1×, with 1× as the default selection", () => {
    expect([...PLAYBACK_SPEEDS]).toEqual([0.25, 0.5, 0.75, 1]);
    render(<SpeedControl rate={1} onChange={() => undefined} />);
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["0.25×", "0.5×", "0.75×", "1×"]);
    expect(screen.getByRole("radio", { name: "Playback speed 1×" }).getAttribute("aria-checked")).toBe("true");
  });

  it("sets playbackRate (and the default rate, so it survives a reload), keeping pitch", () => {
    const v = document.createElement("video");
    applyPlaybackSpeed(v, 0.25);
    expect(v.playbackRate).toBe(0.25);
    expect(v.defaultPlaybackRate).toBe(0.25);
    expect((v as HTMLVideoElement & { preservesPitch?: boolean }).preservesPitch).toBe(true);
    // seeking and pausing do not change it
    v.currentTime = 12;
    v.pause();
    expect(v.playbackRate).toBe(0.25);
    applyPlaybackSpeed(v, 1);
    expect(v.playbackRate).toBe(1);
  });

  it("does not touch the element's time, duration or any clip values", () => {
    const v = document.createElement("video");
    Object.defineProperty(v, "duration", { value: 5400, configurable: true });
    v.currentTime = 61.5;
    applyPlaybackSpeed(v, 0.5);
    expect(v.currentTime).toBe(61.5);
    expect(v.duration).toBe(5400);
  });

  it("is safe with no element or a browser that rejects the rate", () => {
    expect(() => applyPlaybackSpeed(null, 0.5)).not.toThrow();
    const v = document.createElement("video");
    Object.defineProperty(v, "playbackRate", { set() { throw new DOMException("NotSupportedError"); }, get: () => 1 });
    expect(() => applyPlaybackSpeed(v, 0.25)).not.toThrow();
  });

  it("radio buttons call back with the chosen speed", () => {
    function Host() { const [r, setR] = useState<number>(1); return <><SpeedControl rate={r} onChange={setR} /><span data-testid="r">{r}</span></>; }
    render(<Host />);
    fireEvent.click(screen.getByRole("radio", { name: "Playback speed 0.5×" }));
    expect(screen.getByTestId("r").textContent).toBe("0.5");
    expect(screen.getByRole("radio", { name: "Playback speed 0.5×" }).getAttribute("aria-checked")).toBe("true");
  });
});
