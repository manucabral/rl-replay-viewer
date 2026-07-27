import { describe, expect, it } from "vitest";
import { classifyRenderBottleneck } from "./frameProfiler";

describe("classifyRenderBottleneck", () => {
  it("distinguishes CPU, GPU and mixed pressure", () => {
    expect(classifyRenderBottleneck(12, 24)).toBe("gpu");
    expect(classifyRenderBottleneck(24, 12)).toBe("cpu");
    expect(classifyRenderBottleneck(25, 26)).toBe("mixed");
  });

  it("handles unsupported GPU timers", () => {
    expect(classifyRenderBottleneck(8, null)).toBe("unknown");
    expect(classifyRenderBottleneck(null, null)).toBe("unknown");
  });
});
