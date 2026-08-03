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
    expect(analysis.segments.some((segment) => segment.role === "second")).toBe(
      true,
    );
    expect(analysis.segments.some((segment) => segment.role === "third")).toBe(
      false,
    );
    expect(
      analysis.findings.some((finding) => finding.kind === "no_last_man"),
    ).toBe(true);
    expect(analysis.teamSize).toBe(2);
    expect(analysis.format).toBe("doubles");
    expect(
      analysis.findings.some((finding) => finding.kind === "rotation_cut"),
    ).toBe(false);
  });

  it("keeps a distinct third man role in Standard", () => {
    const players = ["first", "second", "third"].map((id, index) => ({
      id,
      name: id,
      team: 0 as const,
      stride: 7 as const,
      samples: new Float32Array([
        0, index * 700, 100, 700 - index * 900, 0, 50, 0,
        2, index * 700, 100, 700 - index * 900, 0, 50, 0,
      ]),
    }));
    const dataset: ReplayAnalysisDataset = {
      duration: 2,
      ballStride: 5,
      ball: new Float32Array([0, 0, 100, 500, 0, 2, 0, 100, 500, 0]),
      players,
    };

    const analysis = analyzeRotations(dataset, { blue: 1, orange: -1 });

    expect(analysis.format).toBe("standard");
    expect(analysis.teamSize).toBe(3);
    expect(analysis.segments.some((segment) => segment.role === "third")).toBe(
      true,
    );
  });

  it("detects a sustained double commit", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 1.2,
      ballStride: 5,
      ball: new Float32Array([0, 0, 100, 500, 500, 1.2, 0, 100, 500, 500]),
      players: ["one", "two"].map((id, index) => ({
        id,
        name: id,
        team: 0,
        stride: 7 as const,
        samples: new Float32Array([
          0, index * 100, 20, 450, 1000, 50, 0,
          1.2, index * 100, 20, 520, 1000, 45, 0,
        ]),
      })),
    };
    const analysis = analyzeRotations(dataset, { blue: 1, orange: -1 });
    expect(
      analysis.findings.some((finding) => finding.kind === "double_commit"),
    ).toBe(true);
  });
});
