import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import {
  computeNextGoalProbabilities,
  nextGoalProbabilityAt,
} from "./stateValue";
import { EMPTY_TACTICAL_ANALYSIS } from "./tacticalAnalysis";

describe("next-goal state value", () => {
  it("samples at 5 Hz and returns normalized probabilities", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 1,
      liveIntervals: [{ start: 0, end: 1 }],
      ballStride: 5,
      ball: new Float32Array([0, 0, 100, 0, 0, 1, 0, 100, 3500, 1800]),
      players: [
        {
          id: "blue",
          name: "Blue",
          team: 0,
          stride: 7,
          samples: new Float32Array([0, 0, 20, 1000, 1000, 50, 0, 1, 0, 20, 3000, 1000, 40, 0]),
        },
        {
          id: "orange",
          name: "Orange",
          team: 1,
          stride: 7,
          samples: new Float32Array([0, 0, 20, 4500, 1000, 50, 0, 1, 0, 20, 4600, 1000, 40, 0]),
        },
      ],
    };
    const tactical = {
      ...EMPTY_TACTICAL_ANALYSIS,
      possessionSegments: [{ start: 0, end: 1, team: 0 as const }],
    };
    const samples = computeNextGoalProbabilities(dataset, tactical);
    expect(samples.length).toBe(6);
    for (const sample of samples) {
      expect(sample.blueGoal + sample.orangeGoal + sample.neutral).toBeCloseTo(1, 8);
    }
    expect(samples.at(-1)!.blueGoal).toBeGreaterThan(samples.at(-1)!.orangeGoal);
    expect(nextGoalProbabilityAt(samples, 0.61)?.time).toBeCloseTo(0.6, 6);
  });
});
