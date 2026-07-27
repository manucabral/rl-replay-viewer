import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import { analyzeRotations } from "./rotationAnalysis";

describe("rotation analysis", () => {
  it("assigns roles and detects a team with no last man", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 2,
      ballStride: 5,
      ball: new Float32Array([
        0, 0, 100, 0, 500,
        2, 0, 100, 0, 500,
      ]),
      players: [
        {
          id: "first",
          name: "First",
          team: 0,
          stride: 7,
          samples: new Float32Array([
            0, 0, 100, 900, 0, 50, 0,
            2, 0, 100, 900, 0, 50, 0,
          ]),
        },
        {
          id: "last",
          name: "Last",
          team: 0,
          stride: 7,
          samples: new Float32Array([
            0, 100, 100, 1000, 0, 50, 0,
            2, 100, 100, 1000, 0, 50, 0,
          ]),
        },
      ],
    };
    const analysis = analyzeRotations(dataset, { blue: 1, orange: -1 });
    expect(analysis.segments.some((segment) => segment.role === "first")).toBe(
      true,
    );
    expect(analysis.segments.some((segment) => segment.role === "third")).toBe(
      true,
    );
    expect(
      analysis.findings.some((finding) => finding.kind === "no_last_man"),
    ).toBe(true);
  });
});
