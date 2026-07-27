import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import { analyzeReplayTactics } from "./tacticalAnalysis";

describe("tactical analysis", () => {
  it("builds heatmaps and detects a stable turnover", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 2,
      ballStride: 5,
      ball: new Float32Array([
        0, 0, 100, 0, 0,
        0.5, 100, 100, 0, 0,
        1, 200, 100, 0, 0,
        1.5, 300, 100, 0, 0,
        2, 400, 100, 0, 0,
      ]),
      players: [
        {
          id: "blue",
          name: "Blue",
          team: 0,
          stride: 7,
          samples: new Float32Array([
            0, 30, 100, 0, 0, 50, 0,
            0.5, 120, 100, 0, 0, 50, 0,
            1, -2000, 100, 0, 0, 50, 0,
            1.5, -2000, 100, 0, 0, 50, 0,
            2, -2000, 100, 0, 0, 50, 0,
          ]),
        },
        {
          id: "orange",
          name: "Orange",
          team: 1,
          stride: 7,
          samples: new Float32Array([
            0, 2000, 100, 0, 0, 50, 0,
            0.5, 2000, 100, 0, 0, 50, 0,
            1, 230, 100, 0, 0, 50, 0,
            1.5, 320, 100, 0, 0, 50, 0,
            2, 420, 100, 0, 0, 50, 0,
          ]),
        },
      ],
    };
    const analysis = analyzeReplayTactics(dataset);
    expect(analysis.events.some((event) => event.kind === "turnover")).toBe(
      true,
    );
    expect(analysis.heatmaps.maxima.ball).toBeGreaterThan(0);
    expect(analysis.possession.blueSeconds).toBeGreaterThan(0);
    expect(analysis.possession.orangeSeconds).toBeGreaterThan(0);
    expect(analysis.possessionSegments.length).toBeGreaterThan(0);
    expect(analysis.plays.length).toBeGreaterThan(0);
    expect(analysis.plays[0].end).toBeGreaterThan(
      analysis.plays[0].start,
    );
  });
});
