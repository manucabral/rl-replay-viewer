import { describe, expect, it } from "vitest";
import {
  RECENT_PATH_SECONDS,
  recentPathSampleRange,
} from "./TacticalMap";

describe("tactical map recent routes", () => {
  it("limits trails to the fixed ten-second replay window", () => {
    const samples = new Float32Array(
      Array.from({ length: 31 }, (_, time) => [
        time, time * 10, 0, 0, 0, 50, 0,
      ]).flat(),
    );
    expect(RECENT_PATH_SECONDS).toBe(10);
    expect(recentPathSampleRange(samples, 7, 25)).toEqual([15, 25]);
    expect(recentPathSampleRange(samples, 7, 5)).toEqual([0, 5]);
  });
});
