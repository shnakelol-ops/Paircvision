// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import InternalLauncherPage from "../pages/InternalLauncherPage";

afterEach(() => cleanup());

describe("internal launcher", () => {
  it("has one PáircCreations entry (to the workspace) and no separate Match Clipper entry", () => {
    render(<InternalLauncherPage />);
    expect(screen.getAllByText("PáircCreations")).toHaveLength(1);
    expect(screen.queryByText("Match Clipper")).toBeNull();
    const row = screen.getByText("PáircCreations").closest("button, a") as HTMLElement | null;
    expect(row).toBeTruthy();
  });
});
