export type GpuBudgetLevel = "healthy" | "constrained" | "critical";

export interface GpuBudgetInput {
  textures: number;
  geometries: number;
  renderTargets: number;
  drawCalls: number;
  triangles: number;
  softwareRenderer?: boolean;
}

export interface GpuBudgetAssessment {
  level: GpuBudgetLevel;
  score: number;
}

/** A stable proxy for GPU pressure when WebGL cannot expose allocated bytes. */
export function assessGpuBudget(input: GpuBudgetInput): GpuBudgetAssessment {
  const score =
    input.textures * 3.5 +
    input.geometries * 0.2 +
    input.renderTargets * 18 +
    input.drawCalls * 0.12 +
    (input.triangles / 100_000) * 3;
  const multiplier = input.softwareRenderer ? 0.62 : 1;
  const constrainedAt = 190 * multiplier;
  const criticalAt = 310 * multiplier;
  return {
    score: Math.round(score),
    level:
      score >= criticalAt
        ? "critical"
        : score >= constrainedAt
          ? "constrained"
          : "healthy",
  };
}
