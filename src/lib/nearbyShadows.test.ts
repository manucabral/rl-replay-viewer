import { describe, expect, it } from "vitest";
import {
  shadowBudgetForLod,
  shadowGpuTierForFrame,
} from "./nearbyShadows";

describe("shadowBudgetForLod", () => {
  it("reduces resolution, range and update frequency under load", () => {
    const high = shadowBudgetForLod("high");
    const low = shadowBudgetForLod("low");
    expect(high.mapSize).toBeGreaterThan(low.mapSize);
    expect(high.distance).toBeGreaterThan(low.distance);
    expect(high.intervalMs).toBeLessThan(low.intervalMs);
  });
});

describe("shadowGpuTierForFrame", () => {
  it("uses the GPU frame budget and hysteresis", () => {
    expect(shadowGpuTierForFrame(12, 60)).toBe("reduced");
    expect(shadowGpuTierForFrame(8, 120)).toBe("minimal");
    expect(shadowGpuTierForFrame(7, 60, "minimal")).toBe("reduced");
    expect(shadowGpuTierForFrame(9, 60, "reduced")).toBe("reduced");
    expect(shadowGpuTierForFrame(6, 60, "reduced")).toBe("normal");
  });
});
