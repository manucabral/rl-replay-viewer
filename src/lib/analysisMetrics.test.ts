import { describe, expect, it } from "vitest";
import { intervalMetrics } from "./analysisMetrics";
import type { ReplayAnalysisTrack } from "./binaryMotion";

describe("intervalMetrics", () => {
  it("compares speed, distance, boost and average position", () => {
    const track: ReplayAnalysisTrack = {
      id: "one",
      name: "Player",
      team: 0,
      stride: 7,
      samples: new Float32Array([
        0, 0, 0, 0, 1000, 80, 1,
        1, 100, 0, 0, 2000, 60, 1,
        2, 200, 0, 0, 3000, 50, 0,
      ]),
    };
    const metrics = intervalMetrics(track, { start: 0, end: 2 });
    expect(metrics.averageSpeedKph).toBeCloseTo(72);
    expect(metrics.distanceMeters).toBeCloseTo(2);
    expect(metrics.boostUsed).toBeCloseTo(30);
    expect(metrics.averagePosition.x).toBeCloseTo(1);
    expect(metrics.samples).toBe(3);
  });
});
