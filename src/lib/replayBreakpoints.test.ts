import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createReplayBreakpoint,
  readReplayBreakpoints,
  writeReplayBreakpoints,
} from "./replayBreakpoints";

describe("replay breakpoints", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("persists sorted breakpoints independently for each replay", () => {
    writeReplayBreakpoints("replay-a", [
      { id: "late", time: 42, label: "Late", createdAt: 2 },
      { id: "early", time: 8, label: "Early", createdAt: 1 },
    ]);

    expect(readReplayBreakpoints("replay-a").map((item) => item.id)).toEqual([
      "early",
      "late",
    ]);
    expect(readReplayBreakpoints("replay-b")).toEqual([]);
  });

  it("creates a safe default label and clamps negative time", () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue(
      "00000000-0000-4000-8000-000000000001",
    );

    expect(createReplayBreakpoint(-4, "  ", 2)).toMatchObject({
      id: "00000000-0000-4000-8000-000000000001",
      time: 0,
      label: "Breakpoint 03",
    });
  });
});
