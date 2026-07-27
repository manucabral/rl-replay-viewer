import { describe, expect, it } from "vitest";
import { classifyGpuRenderer } from "./playerPerformance";

describe("classifyGpuRenderer", () => {
  it("detects software WebGL renderers", () => {
    expect(classifyGpuRenderer("ANGLE (Google, Vulkan SwiftShader)")).toBe(
      "software",
    );
    expect(classifyGpuRenderer("llvmpipe (LLVM 17.0)")).toBe("software");
  });

  it("recognizes hardware and unknown renderers", () => {
    expect(classifyGpuRenderer("NVIDIA GeForce RTX 3060")).toBe("hardware");
    expect(classifyGpuRenderer("")).toBe("unknown");
  });
});
