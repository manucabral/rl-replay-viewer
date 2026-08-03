import { describe, expect, it } from "vitest";
import { assessGpuBudget } from "./gpuBudget";

describe("assessGpuBudget", () => {
  it("keeps a small scene healthy", () => {
    expect(
      assessGpuBudget({
        textures: 12,
        geometries: 30,
        renderTargets: 1,
        drawCalls: 40,
        triangles: 300_000,
      }).level,
    ).toBe("healthy");
  });

  it("tightens the budget for software rendering", () => {
    const input = {
      textures: 30,
      geometries: 80,
      renderTargets: 2,
      drawCalls: 120,
      triangles: 900_000,
    };
    expect(assessGpuBudget(input).level).toBe("constrained");
    expect(
      assessGpuBudget({ ...input, softwareRenderer: true }).level,
    ).toBe("critical");
  });
});
