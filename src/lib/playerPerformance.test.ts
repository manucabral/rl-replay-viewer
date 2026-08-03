import { describe, expect, it } from "vitest";
import {
  adaptiveAntialiasingMode,
  classifyGpuRenderer,
  fullHdRenderScale,
  minimumFrameRateTarget,
  performanceAntialiasingMode,
  precompileReplayShaders,
  renderFrameIntervalMs,
} from "./playerPerformance";

describe("renderFrameIntervalMs", () => {
  it("permits render cadences up to 120 FPS", () => {
    expect(renderFrameIntervalMs(120)).toBeCloseTo(1000 / 120);
    expect(renderFrameIntervalMs(60)).toBeCloseTo(1000 / 60);
    expect(renderFrameIntervalMs(30)).toBeCloseTo(1000 / 30);
  });
});

describe("minimumFrameRateTarget", () => {
  it("never uses a 30 FPS gate on accelerated high-frame-rate playback", () => {
    expect(minimumFrameRateTarget(true, "hardware")).toBe(60);
    expect(minimumFrameRateTarget(true, "unknown")).toBe(60);
    expect(minimumFrameRateTarget(true, "software")).toBe(30);
    expect(minimumFrameRateTarget(false, "hardware")).toBe(30);
  });
});

describe("performanceAntialiasingMode", () => {
  it("uses FXAA instead of SMAA above 60 FPS and disables AA under pressure", () => {
    expect(performanceAntialiasingMode("smaa", 120, false)).toBe("fxaa");
    expect(performanceAntialiasingMode("fxaa", 120, true)).toBe("none");
    expect(performanceAntialiasingMode("smaa", 60, false)).toBe("smaa");
  });
});

describe("precompileReplayShaders", () => {
  it("warms material variants before compiling the real scene", async () => {
    const calls: string[] = [];
    const player = {
      renderer: {
        compileAsync: async () => {
          calls.push("scene");
        },
      },
      scene: {},
      camera: {},
    };
    const materialPlugin = {
      precompile: async () => {
        calls.push("variants");
        return 2;
      },
    };

    await expect(
      precompileReplayShaders(player as never, materialPlugin as never),
    ).resolves.toBe("ready");
    expect(calls).toEqual(["variants", "scene"]);
  });

  it("does not compile the scene if playback starts during variant warmup", async () => {
    let paused = true;
    const player = {
      renderer: { compileAsync: async () => undefined },
      scene: {},
      camera: {},
    };
    const materialPlugin = {
      precompile: async () => {
        paused = false;
        return 1;
      },
    };

    await expect(
      precompileReplayShaders(
        player as never,
        materialPlugin as never,
        () => paused,
      ),
    ).resolves.toBe("cancelled");
  });
});

describe("adaptiveAntialiasingMode", () => {
  it("selects SMAA only for capable or explicitly maximal profiles", () => {
    expect(adaptiveAntialiasingMode("max", "software")).toBe("smaa");
    expect(adaptiveAntialiasingMode("auto", "hardware", "high")).toBe("smaa");
    expect(adaptiveAntialiasingMode("auto", "hardware", "medium")).toBe("fxaa");
    expect(adaptiveAntialiasingMode("fluid", "hardware", "high")).toBe("fxaa");
    expect(adaptiveAntialiasingMode("extreme", "hardware", "high")).toBe("none");
  });
});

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
