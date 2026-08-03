import type { LodLevel } from "../../lib/automaticLod";
import type { RenderBottleneck } from "../../lib/frameProfiler";
import type { GpuBudgetLevel } from "../../lib/gpuBudget";
import type { StadiumLodLevel } from "../../lib/stadiumLod";
import type { AdvancedRenderSettings, RenderQuality } from "../../types";
import type { FrameRateTarget } from "./policy";

export const PERFORMANCE_TELEMETRY_EVENT = "replay-performance";
export const RECALIBRATE_DEVICE_EVENT = "replay-recalibrate-device";

export type CalibrationStatus = "pending" | "calibrating" | "ready";
export type ShaderCacheStatus =
  | "idle"
  | "warming"
  | "ready"
  | "unsupported"
  | "error";

export interface PerformanceTelemetry {
  fps: number | null;
  fpsLow1: number | null;
  slowFrames: number;
  stutterCause: "none" | "cpu" | "gpu" | "gc" | "mixed";
  width: number;
  height: number;
  quality: RenderQuality;
  scale: number;
  state: "live" | "standby";
  targetFps: FrameRateTarget;
  lod: LodLevel;
  stadiumLod: StadiumLodLevel;
  shadows: "near" | "contact" | "off";
  gpu: string;
  gpuMode: "hardware" | "software" | "unknown";
  drawCalls: number;
  triangles: number;
  stadiumBatches: number;
  batchedMeshes: number;
  stadiumInstances: number;
  stadiumDrawCallsSaved: number;
  cpuMs: number | null;
  gpuMs: number | null;
  bottleneck: RenderBottleneck;
  gpuProfilerSupported: boolean;
  gpuTextures: number;
  gpuGeometries: number;
  gpuRenderTargets: number;
  gpuBudget: GpuBudgetLevel;
  gpuBudgetScore: number;
  gpuEstimatedBytes: number;
  particleEmissionsSkipped: number;
  calibrationStatus: CalibrationStatus;
  calibrationProgress: number;
  deviceProfileDpr: number | null;
  shaderCache: ShaderCacheStatus;
}

export interface PlayerPerformanceController {
  invalidate: () => void;
  setQuality: (quality: RenderQuality) => void;
  setAdvancedSettings: (settings: AdvancedRenderSettings) => void;
  dispose: () => void;
}
