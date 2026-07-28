import { describe, expect, it } from "vitest";
import {
  classifyGpuRenderer,
  fullHdRenderScale,
} from "./playerPerformance";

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

describe("fullHdRenderScale", () => {
  it("keeps Max at Full HD or higher in landscape", () => {
    expect(fullHdRenderScale(1280, 720)).toBe(1.5);
    expect(fullHdRenderScale(1920, 1080)).toBe(1);
    expect(fullHdRenderScale(2560, 1440)).toBe(1);
  });

  it("uses portrait Full HD on narrow screens", () => {
    expect(fullHdRenderScale(360, 640)).toBe(3);
    expect(fullHdRenderScale(1080, 1920)).toBe(1);
  });
});
