import type { LodLevel } from "../../lib/automaticLod";
import type { AntialiasingMode } from "../../lib/postProcessing";
import type { RenderQuality } from "../../types";

export const BASE_FRAME_INTERVAL_MS = 1000 / 30;
export const HIGH_FRAME_INTERVAL_MS = 1000 / 60;
export const ULTRA_FRAME_INTERVAL_MS = 1000 / 120;
export const HIGH_FPS_CLIMB_SAMPLES = 3;
export const HIGH_FPS_DROP_SAMPLES = 2;
export const ULTRA_FPS_CLIMB_FRAME_COST_MS = 10;
export const ULTRA_FPS_DROP_FRAME_COST_MS = 12;
export const ULTRA_FPS_MIN_REFRESH = 72;
export const EXTREME_PLAYING_PIXELS = 640 * 360;
export const EXTREME_PAUSED_PIXELS = 960 * 540;
export const FLUID_PLAYING_PIXELS = 1280 * 720;
export const FLUID_PAUSED_PIXELS = 1600 * 900;
export const AUTO_PLAYING_PIXELS = 1440 * 810;
export const TRANSITION_RENDER_MS = 420;
export const FRAME_DEADLINE_TOLERANCE_MS = 1;
export const CALIBRATION_SAMPLE_COUNT = 4;

const FULL_HD_LONG_EDGE = 1920;
const FULL_HD_SHORT_EDGE = 1080;

export type FrameRateTarget = 30 | 60 | 120;

export function renderFrameIntervalMs(targetFps: FrameRateTarget): number {
  if (targetFps === 120) return ULTRA_FRAME_INTERVAL_MS;
  return targetFps === 60 ? HIGH_FRAME_INTERVAL_MS : BASE_FRAME_INTERVAL_MS;
}

export function minimumFrameRateTarget(
  highFrameRate: boolean,
  gpuMode: "hardware" | "software" | "unknown",
): 30 | 60 {
  return highFrameRate && gpuMode !== "software" ? 60 : 30;
}

export function scaleForPixels(
  viewport: HTMLElement,
  targetPixels: number,
  minimum = 0.3,
): number {
  const pixels = Math.max(1, viewport.clientWidth * viewport.clientHeight);
  return Math.max(minimum, Math.min(1, Math.sqrt(targetPixels / pixels)));
}

export function fullHdRenderScale(width: number, height: number): number {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const landscape = safeWidth >= safeHeight;
  const targetWidth = landscape ? FULL_HD_LONG_EDGE : FULL_HD_SHORT_EDGE;
  const targetHeight = landscape ? FULL_HD_SHORT_EDGE : FULL_HD_LONG_EDGE;
  return Math.max(1, targetWidth / safeWidth, targetHeight / safeHeight);
}

export function classifyGpuRenderer(
  renderer: string,
): "hardware" | "software" | "unknown" {
  if (!renderer) return "unknown";
  if (/swiftshader|llvmpipe|software|microsoft basic render/i.test(renderer)) {
    return "software";
  }
  return "hardware";
}

export function adaptiveAntialiasingMode(
  quality: RenderQuality,
  gpuMode: "hardware" | "software" | "unknown",
  profileLod?: LodLevel,
): AntialiasingMode {
  if (quality === "extreme") return "none";
  if (quality === "max") return "smaa";
  if (quality === "auto" && gpuMode === "hardware" && profileLod === "high") {
    return "smaa";
  }
  return "fxaa";
}

export function performanceAntialiasingMode(
  preferred: AntialiasingMode,
  targetFps: FrameRateTarget,
  reduced: boolean,
): AntialiasingMode {
  if (reduced) return "none";
  return targetFps > 60 && preferred === "smaa" ? "fxaa" : preferred;
}
