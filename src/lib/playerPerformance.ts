import type { ReplayPlayer } from "@rlrml/player";
import type { AdvancedRenderSettings, RenderQuality } from "../types";
import type { AutomaticLodPlugin, LodLevel } from "./automaticLod";
import type { NearbyShadowsPlugin } from "./nearbyShadows";
import type { StadiumLodLevel, StadiumLodPlugin } from "./stadiumLod";
import type { AdaptivePlayerOverlayPlugin } from "./adaptivePlayerOverlay";
import type {
  BoostCullingLevel,
  LightweightBoostPadsPlugin,
} from "./lightweightBoostPads";
import type { MaterialLodPlugin } from "./materialLod";
import type { CulledBoostTrailsPlugin } from "./culledBoostTrails";
import type { ContactShadowsPlugin } from "./contactShadows";
import type { PostProcessingPlugin } from "./postProcessing";
import {
  classifyRenderBottleneck,
  createFrameProfiler,
  type RenderBottleneck,
} from "./frameProfiler";
import {
  buildDeviceProfile,
  clearDeviceProfile,
  deviceProfileKey,
  loadDeviceProfile,
  saveDeviceProfile,
  type CalibrationSample,
  type DeviceRenderProfile,
} from "./deviceProfile";

const EXTREME_FRAME_INTERVAL_MS = 1000 / 30;
const FLUID_FRAME_INTERVAL_MS = 1000 / 30;
const BASE_FRAME_INTERVAL_MS = 1000 / 30;
const HIGH_FRAME_INTERVAL_MS = 1000 / 60;
// Frame cost (measured independently of any FPS cap) must stay comfortably
// under the 60 FPS budget before climbing; a wider margin is required to
// drop back down so the target doesn't flap at the edge.
const HIGH_FPS_CLIMB_FRAME_COST_MS = 12;
const HIGH_FPS_CLIMB_SAMPLES = 3;
const HIGH_FPS_DROP_FPS = 52;
const HIGH_FPS_DROP_FRAME_COST_MS = 15;
const HIGH_FPS_DROP_SAMPLES = 2;
const EXTREME_PLAYING_PIXELS = 640 * 360;
const EXTREME_PAUSED_PIXELS = 960 * 540;
const FLUID_PLAYING_PIXELS = 1280 * 720;
const FLUID_PAUSED_PIXELS = 1600 * 900;
const AUTO_PLAYING_PIXELS = 1440 * 810;
const FULL_HD_LONG_EDGE = 1920;
const FULL_HD_SHORT_EDGE = 1080;
const TRANSITION_RENDER_MS = 420;
const FRAME_DEADLINE_TOLERANCE_MS = 1;
const CALIBRATION_SAMPLE_COUNT = 4;
export const PERFORMANCE_TELEMETRY_EVENT = "replay-performance";
export const RECALIBRATE_DEVICE_EVENT = "replay-recalibrate-device";
export const INVALIDATE_RENDER_EVENT = "replay-invalidate-render";

type CalibrationStatus = "pending" | "calibrating" | "ready";
type ShaderCacheStatus =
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
  targetFps: 30 | 60;
  lod: LodLevel;
  stadiumLod: StadiumLodLevel;
  shadows: "near" | "contact" | "off";
  gpu: string;
  gpuMode: "hardware" | "software" | "unknown";
  drawCalls: number;
  triangles: number;
  stadiumBatches: number;
  batchedMeshes: number;
  cpuMs: number | null;
  gpuMs: number | null;
  bottleneck: RenderBottleneck;
  gpuProfilerSupported: boolean;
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

function scaleForPixels(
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
  return Math.max(
    1,
    targetWidth / safeWidth,
    targetHeight / safeHeight,
  );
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

function readGpuRenderer(player: ReplayPlayer): string {
  try {
    const gl = player.renderer.getContext();
    const extension = gl.getExtension("WEBGL_debug_renderer_info") as
      | { UNMASKED_RENDERER_WEBGL: number }
      | null;
    return String(
      extension
        ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER),
    );
  } catch {
    return "";
  }
}

export function installPlayerPerformanceController(
  player: ReplayPlayer,
  viewport: HTMLDivElement,
  initialQuality: RenderQuality,
  initialSettings: AdvancedRenderSettings,
): PlayerPerformanceController {
  const originalRenderFrame = player.renderFrame.bind(player);
  let quality = initialQuality;
  let settings = initialSettings;
  let playing = false;
  let dirty = true;
  let renderUntil = performance.now() + TRANSITION_RENDER_MS;
  let lastRenderedAt = Number.NEGATIVE_INFINITY;
  let accumulatedDelta = 0;
  let sampleStartedAt = performance.now();
  let renderedFrames = 0;
  let fluidPlayingScale = scaleForPixels(viewport, FLUID_PLAYING_PIXELS);
  let autoPlayingScale = scaleForPixels(viewport, AUTO_PLAYING_PIXELS, 0.35);
  let appliedScale = -1;
  let lastPausedSignature = "";
  let measuredFps: number | null = null;
  let measuredFpsLow1: number | null = null;
  let slowFrames = 0;
  let stutterCause: PerformanceTelemetry["stutterCause"] = "none";
  const frameDurations = new Float32Array(300);
  let frameDurationCount = 0;
  let frameDurationCursor = 0;
  let previousRenderedAt = 0;
  let previousHeapBytes: number | null = null;
  let lodLevel: LodLevel = initialQuality === "extreme" ? "extreme" : "high";
  let healthyLodSamples = 0;
  let stadiumLod: StadiumLodLevel =
    initialQuality === "extreme" ? "minimal" : "full";
  let shadowsEnabled = initialQuality === "max";
  let lowShadowSamples = 0;
  let healthyShadowSamples = 0;
  let poorStadiumSamples = 0;
  let healthyStadiumSamples = 0;
  let boostCullingLevel: BoostCullingLevel =
    initialQuality === "extreme" ? "aggressive" : "adaptive";
  const gpu = readGpuRenderer(player);
  const gpuMode = classifyGpuRenderer(gpu);
  const profileKey = deviceProfileKey(
    gpu,
    viewport.clientWidth,
    viewport.clientHeight,
    window.devicePixelRatio || 1,
  );
  let deviceProfile: DeviceRenderProfile | null =
    loadDeviceProfile(profileKey);
  let calibrationSamples: CalibrationSample[] = [];
  let calibrationStatus: CalibrationStatus = deviceProfile
    ? "ready"
    : "pending";
  let shaderCache: ShaderCacheStatus = "idle";
  let shaderWarmupScheduled = false;
  let shaderIdleHandle: number | null = null;
  let shaderTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const frameProfiler = createFrameProfiler(player.renderer);
  let measuredCpuMs: number | null = null;
  let measuredGpuMs: number | null = null;
  let requestedStadiumLod: StadiumLodLevel = stadiumLod;
  let requestedShadows = initialQuality === "max";
  let requestedShadowsAutomatic = false;
  let activeTargetFps: 30 | 60 = 30;
  let highFpsClimbSamples = 0;
  let highFpsDropSamples = 0;

  const lodPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "automatic-lod") as
    | AutomaticLodPlugin
    | undefined;
  const shadowsPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "nearby-shadows") as
    | NearbyShadowsPlugin
    | undefined;
  const contactShadowsPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "contact-shadows") as
    | ContactShadowsPlugin
    | undefined;
  const stadiumPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "stadium-lod") as
    | StadiumLodPlugin
    | undefined;
  const overlayPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "adaptive-player-overlay") as
    | AdaptivePlayerOverlayPlugin
    | undefined;
  const boostPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "boost-pads") as
    | LightweightBoostPadsPlugin
    | undefined;
  const materialPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "material-lod") as
    | MaterialLodPlugin
    | undefined;
  const boostTrailsPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "culled-boost-trails") as
    | CulledBoostTrailsPlugin
    | undefined;
  const postProcessingPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "post-processing") as
    | PostProcessingPlugin
    | undefined;

  const applyBoostCulling = (nextLevel: BoostCullingLevel) => {
    boostCullingLevel = nextLevel;
    boostPlugin?.setCullingLevel(nextLevel);
    viewport.dataset.renderBoostCulling = nextLevel;
  };
  applyBoostCulling(boostCullingLevel);

  const applyStadiumLod = (nextLevel: StadiumLodLevel) => {
    requestedStadiumLod = nextLevel;
    const effectiveLevel =
      quality === "max"
        ? "full"
        : settings.stadium === "auto"
          ? nextLevel
          : settings.stadium;
    if (stadiumLod === effectiveLevel) return;
    stadiumLod = effectiveLevel;
    stadiumPlugin?.setLevel(effectiveLevel);
    viewport.dataset.renderStadium = effectiveLevel;
    dirty = true;
  };
  stadiumPlugin?.setLevel(stadiumLod);
  viewport.dataset.renderStadium = stadiumLod;

  const applyPostProcessing = () => {
    // FXAA is a single cheap full-screen pass — safe everywhere except
    // Extreme, where every millisecond of frame budget already goes toward
    // holding 30 FPS on the weakest devices.
    postProcessingPlugin?.setFxaaEnabled(quality !== "extreme");
    // Bloom adds a second, smaller offscreen scene render every frame — only
    // worth it on Max, or on Auto once the LOD has settled at "high" (the
    // same "healthy" signal the rest of this file gates optional effects on).
    postProcessingPlugin?.setBloomEnabled(
      quality === "max" || (quality === "auto" && lodLevel === "high"),
    );
  };
  applyPostProcessing();

  const applyShadows = (enabled: boolean, automatic = false) => {
    requestedShadows = enabled;
    requestedShadowsAutomatic = automatic;
    // Automatic profiles use the one-draw-call contact layer. The directional
    // shadow map remains available only when explicitly forced in Advanced.
    shadowsEnabled =
      quality === "max"
        ? enabled
        : settings.shadows === "on" && enabled;
    player.renderer.shadowMap.enabled = shadowsEnabled;
    shadowsPlugin?.setEnabled(shadowsEnabled);
    contactShadowsPlugin?.setEnabled(settings.shadows !== "off");
    viewport.dataset.renderShadows = shadowsEnabled
      ? "near"
      : settings.shadows === "off"
        ? "off"
        : "contact";
    dirty = true;
  };

  const applyLod = (nextLevel: LodLevel) => {
    const changed = lodLevel !== nextLevel;
    lodLevel = nextLevel;
    if (changed) {
      lodPlugin?.setLevel(nextLevel);
      overlayPlugin?.setLevel(nextLevel);
      boostTrailsPlugin?.setLevel(nextLevel);
      viewport.dataset.renderLod = nextLevel;
      applyPostProcessing();
    }
    const materialLevel =
      quality === "max"
        ? "high"
        : settings.materials === "auto"
          ? nextLevel
          : settings.materials;
    materialPlugin?.setLevel(materialLevel);
    viewport.dataset.renderMaterialLod = materialLevel;
    if (!changed) return;
    dirty = true;
  };
  lodPlugin?.setLevel(lodLevel);
  overlayPlugin?.setLevel(lodLevel);
  materialPlugin?.setLevel(
    settings.materials === "auto" ? lodLevel : settings.materials,
  );
  boostTrailsPlugin?.setLevel(lodLevel);
  viewport.dataset.renderLod = lodLevel;
  viewport.dataset.renderMaterialLod =
    settings.materials === "auto" ? lodLevel : settings.materials;
  viewport.dataset.renderBoostTrails = "culled-instanced";

  const publishTelemetry = () => {
    const canvas = player.renderer.domElement;
    const batchStats = stadiumPlugin?.getBatchStats() ?? {
      sourceMeshes: 0,
      batches: 0,
    };
    const telemetry: PerformanceTelemetry = {
      fps: measuredFps,
      fpsLow1: measuredFpsLow1,
      slowFrames,
      stutterCause,
      width: canvas.width,
      height: canvas.height,
      quality,
      scale: Math.max(0, appliedScale),
      state: playing ? "live" : "standby",
      targetFps: activeTargetFps,
      lod: lodLevel,
      stadiumLod,
      shadows: (viewport.dataset.renderShadows ??
        "off") as PerformanceTelemetry["shadows"],
      gpu,
      gpuMode,
      drawCalls: player.renderer.info.render.calls,
      triangles: player.renderer.info.render.triangles,
      stadiumBatches: batchStats.batches,
      batchedMeshes: batchStats.sourceMeshes,
      cpuMs: measuredCpuMs,
      gpuMs: measuredGpuMs,
      bottleneck: classifyRenderBottleneck(measuredCpuMs, measuredGpuMs),
      gpuProfilerSupported: frameProfiler.supported,
      calibrationStatus,
      calibrationProgress: deviceProfile
        ? 1
        : calibrationSamples.length / CALIBRATION_SAMPLE_COUNT,
      deviceProfileDpr: deviceProfile?.dprCap ?? null,
      shaderCache,
    };
    viewport.dataset.renderFps =
      telemetry.fps === null ? "" : telemetry.fps.toFixed(0);
    viewport.dataset.renderFpsLow1 =
      telemetry.fpsLow1 === null ? "" : telemetry.fpsLow1.toFixed(0);
    viewport.dataset.renderSlowFrames = String(telemetry.slowFrames);
    viewport.dataset.renderStutterCause = telemetry.stutterCause;
    viewport.dataset.renderState = telemetry.state;
    viewport.dataset.renderTargetFps = String(telemetry.targetFps);
    viewport.dataset.renderWidth = String(telemetry.width);
    viewport.dataset.renderHeight = String(telemetry.height);
    viewport.dataset.renderStadium = stadiumLod;
    viewport.dataset.renderGpu = gpu;
    viewport.dataset.renderGpuMode = gpuMode;
    viewport.dataset.renderDrawCalls = String(telemetry.drawCalls);
    viewport.dataset.renderTriangles = String(telemetry.triangles);
    viewport.dataset.renderStadiumBatches = String(telemetry.stadiumBatches);
    viewport.dataset.renderBatchedMeshes = String(telemetry.batchedMeshes);
    viewport.dataset.renderCpuMs =
      telemetry.cpuMs === null ? "" : telemetry.cpuMs.toFixed(1);
    viewport.dataset.renderGpuMs =
      telemetry.gpuMs === null ? "" : telemetry.gpuMs.toFixed(1);
    viewport.dataset.renderBottleneck = telemetry.bottleneck;
    viewport.dataset.renderGpuProfiler = telemetry.gpuProfilerSupported
      ? "supported"
      : "unsupported";
    viewport.dataset.renderCalibration = telemetry.calibrationStatus;
    viewport.dataset.renderCalibrationProgress =
      telemetry.calibrationProgress.toFixed(2);
    viewport.dataset.renderDeviceProfileDpr =
      telemetry.deviceProfileDpr === null
        ? ""
        : telemetry.deviceProfileDpr.toFixed(2);
    viewport.dataset.renderShaderCache = telemetry.shaderCache;
    viewport.dispatchEvent(
      new CustomEvent<PerformanceTelemetry>(PERFORMANCE_TELEMETRY_EVENT, {
        detail: telemetry,
      }),
    );
  };

  const pausedSignature = (snapshot: ReturnType<typeof player.getSnapshot>) => {
    return [
      snapshot.frameIndex,
      snapshot.cameraViewMode,
      snapshot.attachedPlayerId,
      snapshot.ballCamEnabled,
      snapshot.hitboxWireframesEnabled,
    ].join(":");
  };

  const desiredScale = () => {
    let desired: number;
    if (quality === "max") {
      // Max is the fidelity contract: never render below Full HD, regardless
      // of playback state, viewport size, device DPR or adaptive pressure.
      return fullHdRenderScale(viewport.clientWidth, viewport.clientHeight);
    } else if (quality === "extreme") {
      desired = playing
        ? scaleForPixels(viewport, EXTREME_PLAYING_PIXELS, 0.22)
        : scaleForPixels(viewport, EXTREME_PAUSED_PIXELS, 0.28);
    } else {
      const adaptiveScale =
        quality === "auto" ? autoPlayingScale : fluidPlayingScale;
      desired = playing
        ? adaptiveScale
        : scaleForPixels(viewport, FLUID_PAUSED_PIXELS);
    }
    const profileCap =
      quality === "auto" ? (deviceProfile?.dprCap ?? 1) : 1;
    return Math.min(settings.dprCap, profileCap, desired);
  };

  const applyResolution = () => {
    const nextScale = desiredScale();
    if (Math.abs(nextScale - appliedScale) < 0.01) return;
    appliedScale = nextScale;
    player.renderer.setPixelRatio(nextScale);
    viewport.dataset.renderScale = nextScale.toFixed(2);
    publishTelemetry();
  };

  const invalidate = () => {
    dirty = true;
    renderUntil = performance.now() + TRANSITION_RENDER_MS;
  };

  const applyDeviceRecommendation = () => {
    if (quality !== "auto" || !deviceProfile) return;
    autoPlayingScale = deviceProfile.startingScale;
    applyLod(deviceProfile.lod);
    applyStadiumLod(deviceProfile.stadium);
    applyShadows(deviceProfile.shadows, true);
    applyResolution();
  };

  const setQuality = (nextQuality: RenderQuality) => {
    quality = nextQuality;
    viewport.dataset.renderQuality = quality;
    healthyLodSamples = 0;
    lowShadowSamples = 0;
    healthyShadowSamples = 0;
    poorStadiumSamples = 0;
    healthyStadiumSamples = 0;
    activeTargetFps = 30;
    highFpsClimbSamples = 0;
    highFpsDropSamples = 0;
    applyLod(
      quality === "extreme"
        ? "extreme"
        : quality === "auto" && deviceProfile
          ? deviceProfile.lod
          : "high",
    );
    applyStadiumLod(
      quality === "extreme"
        ? "minimal"
        : quality === "auto" && deviceProfile
          ? deviceProfile.stadium
          : "full",
    );
    applyShadows(
      quality === "max" ||
        (quality === "auto" && Boolean(deviceProfile?.shadows)),
      quality === "auto",
    );
    applyBoostCulling(
      quality === "extreme" ? "aggressive" : "adaptive",
    );
    applyPostProcessing();
    if (quality === "fluid") {
      fluidPlayingScale = scaleForPixels(viewport, FLUID_PLAYING_PIXELS);
    }
    if (quality === "auto") {
      autoPlayingScale =
        deviceProfile?.startingScale ??
        scaleForPixels(viewport, AUTO_PLAYING_PIXELS, 0.35);
      calibrationStatus = deviceProfile
        ? "ready"
        : playing
          ? "calibrating"
          : "pending";
    }
    applyResolution();
    invalidate();
    publishTelemetry();
  };

  const collectCalibrationSample = (fps: number) => {
    if (quality !== "auto" || deviceProfile) return;
    calibrationStatus = "calibrating";
    calibrationSamples.push({
      fps,
      cpuMs: measuredCpuMs,
      gpuMs: measuredGpuMs,
      scale: appliedScale,
    });
    if (calibrationSamples.length < CALIBRATION_SAMPLE_COUNT) return;
    deviceProfile = buildDeviceProfile(
      profileKey,
      calibrationSamples,
      gpuMode === "software",
    );
    saveDeviceProfile(deviceProfile);
    calibrationStatus = "ready";
    applyDeviceRecommendation();
  };

  const scheduleShaderWarmup = () => {
    if (shaderWarmupScheduled || !materialPlugin) return;
    shaderWarmupScheduled = true;
    const warmup = async () => {
      shaderIdleHandle = null;
      shaderTimeoutHandle = null;
      shaderCache = "warming";
      publishTelemetry();
      try {
        await materialPlugin.precompile(player.renderer);
        shaderCache = "ready";
      } catch {
        shaderCache = "error";
      }
      publishTelemetry();
    };
    if ("requestIdleCallback" in window) {
      shaderIdleHandle = window.requestIdleCallback(() => void warmup(), {
        timeout: 3000,
      });
    } else {
      shaderTimeoutHandle = globalThis.setTimeout(() => void warmup(), 700);
    }
  };

  const updateAdaptiveResolution = (fps: number) => {
    if (!playing) return;
    // Same 30-FPS-tuned thresholds as updateAutomaticLod; scale them so
    // "max"/"auto" still react correctly once climbed to a 60 FPS target.
    const fpsScale = activeTargetFps / 30;
    if (quality === "max") return;
    if (quality !== "fluid" && quality !== "auto") return;
    const isAuto = quality === "auto";
    const previousScale = isAuto ? autoPlayingScale : fluidPlayingScale;
    const gpuPressure = measuredGpuMs ?? 0;
    let nextScale = previousScale;
    if (fps < (isAuto ? 25 * fpsScale : 23) || gpuPressure > 28) {
      nextScale = Math.max(0.3, previousScale * 0.84);
    } else if (isAuto && (fps < 28 * fpsScale || gpuPressure > 23)) {
      nextScale = Math.max(0.3, previousScale * 0.95);
    } else if (fps > (isAuto ? 29 * fpsScale : 29) && (!isAuto || gpuPressure < 20)) {
      nextScale = Math.min(1, previousScale * 1.06);
    }
    if (isAuto) autoPlayingScale = nextScale;
    else fluidPlayingScale = nextScale;
    if (Math.abs(previousScale - nextScale) >= 0.01) {
      applyResolution();
    }
  };

  const updateAutomaticLod = (fps: number) => {
    if (!playing) return;
    // "max"/"auto" can now target 60 FPS (see updateFrameRateTarget); these
    // thresholds were tuned against a fixed 30 FPS target, so they'd stop
    // meaning anything once climbed to 60 (e.g. 26fps is fine at a 30
    // target but rough at 60) — scale them to whichever target is active.
    // "fluid" never climbs past 30, so it keeps its fixed thresholds.
    const fpsScale = activeTargetFps / 30;
    if (quality === "max") {
      // Max is a fidelity preset, not an adaptive one: keep every field mesh
      // and the original PBR materials. Only the expensive shadow map may be
      // suspended when frame time collapses.
      applyLod("high");
      applyStadiumLod("full");
      applyBoostCulling("full");
      if (fps < 20 * fpsScale) {
        lowShadowSamples += 1;
        healthyShadowSamples = 0;
        if (lowShadowSamples >= 2 && shadowsEnabled) applyShadows(false, true);
      } else if (fps > 27 * fpsScale && !shadowsEnabled) {
        healthyShadowSamples += 1;
        lowShadowSamples = 0;
        if (healthyShadowSamples >= 6) applyShadows(true);
      } else {
        lowShadowSamples = 0;
        healthyShadowSamples = 0;
      }

      return;
    }
    if (quality === "auto") {
      if (fps < 18 * fpsScale || (measuredGpuMs ?? 0) > 31) {
        healthyLodSamples = 0;
        applyShadows(false, true);
        applyLod("low");
        applyStadiumLod("minimal");
        applyBoostCulling("aggressive");
        return;
      }
      if (fps < 25 * fpsScale || (measuredGpuMs ?? 0) > 24) {
        healthyLodSamples = 0;
        applyShadows(false, true);
        applyLod("medium");
        applyStadiumLod("reduced");
        applyBoostCulling("adaptive");
        return;
      }
      if (fps > 28 * fpsScale && (measuredGpuMs === null || measuredGpuMs < 21)) {
        healthyLodSamples += 1;
        if (healthyLodSamples >= 3) {
          applyLod("high");
          applyStadiumLod("full");
        }
        if (healthyLodSamples >= 8) applyShadows(true);
      } else {
        healthyLodSamples = 0;
      }
      return;
    }
    if (quality !== "fluid") return;
    if (fps < 18) {
      healthyLodSamples = 0;
      applyLod("low");
      applyStadiumLod("minimal");
      return;
    }
    if (fps < 24) {
      healthyLodSamples = 0;
      if (lodLevel === "high") applyLod("medium");
      applyStadiumLod("reduced");
      return;
    }
    if (fps > 28) {
      healthyLodSamples += 1;
      if (healthyLodSamples >= 2 && lodLevel === "low") applyLod("medium");
      if (healthyLodSamples >= 4) {
        applyLod("high");
        applyStadiumLod("full");
      }
    } else {
      healthyLodSamples = 0;
    }
  };

  /**
   * Frame cost (cpuMs/gpuMs) is measured on every rendered frame regardless
   * of the throttling gate, so it stays a valid headroom signal even while
   * capped at 30 FPS. Only Max/Auto ever climb; Fluida/Extremo are meant
   * to stay at their lighter, battery-friendly 30 FPS baseline.
   */
  const updateFrameRateTarget = (fps: number) => {
    if (!playing) return;
    const eligible =
      settings.highFrameRate &&
      gpuMode !== "software" &&
      (quality === "max" || quality === "auto");
    if (!eligible) {
      if (activeTargetFps !== 30) activeTargetFps = 30;
      highFpsClimbSamples = 0;
      highFpsDropSamples = 0;
      return;
    }
    const framePressure = Math.max(measuredCpuMs ?? 0, measuredGpuMs ?? 0);
    if (activeTargetFps === 30) {
      highFpsDropSamples = 0;
      if (
        framePressure > 0 &&
        framePressure < HIGH_FPS_CLIMB_FRAME_COST_MS &&
        lodLevel !== "low"
      ) {
        highFpsClimbSamples += 1;
        if (highFpsClimbSamples >= HIGH_FPS_CLIMB_SAMPLES) {
          activeTargetFps = 60;
          highFpsClimbSamples = 0;
        }
      } else {
        highFpsClimbSamples = 0;
      }
    } else {
      highFpsClimbSamples = 0;
      if (fps < HIGH_FPS_DROP_FPS || framePressure > HIGH_FPS_DROP_FRAME_COST_MS) {
        highFpsDropSamples += 1;
        if (highFpsDropSamples >= HIGH_FPS_DROP_SAMPLES) {
          activeTargetFps = 30;
          highFpsDropSamples = 0;
        }
      } else {
        highFpsDropSamples = 0;
      }
    }
  };

  player.renderFrame = (delta = 0) => {
    const now = performance.now();
    const nextPlaying = delta > 0;
    if (nextPlaying !== playing) {
      playing = nextPlaying;
      measuredFps = null;
      measuredFpsLow1 = null;
      sampleStartedAt = now;
      renderedFrames = 0;
      frameDurationCount = 0;
      frameDurationCursor = 0;
      previousRenderedAt = 0;
      if (!playing) {
        healthyLodSamples = 0;
        poorStadiumSamples = 0;
        healthyStadiumSamples = 0;
        applyLod(
          quality === "extreme"
            ? "extreme"
            : quality === "auto" && deviceProfile
              ? deviceProfile.lod
              : "high",
        );
        applyStadiumLod(
          quality === "extreme"
            ? "minimal"
            : quality === "auto" && deviceProfile
              ? deviceProfile.stadium
              : "full",
        );
        applyBoostCulling(
          quality === "extreme" ? "aggressive" : "adaptive",
        );
        applyShadows(
          quality === "max" ||
            (quality === "auto" && Boolean(deviceProfile?.shadows)),
          quality === "auto",
        );
      } else if (quality === "auto" && !deviceProfile) {
        calibrationStatus = "calibrating";
      }
      applyResolution();
      invalidate();
      publishTelemetry();
    }

    if (!playing) {
      const pausedSnapshot = player.getSnapshot();
      const signature = pausedSignature(pausedSnapshot);
      if (signature !== lastPausedSignature) {
        lastPausedSignature = signature;
        invalidate();
      }
      // Free-fly navigation (WASD/mouse-look) isn't part of the signature
      // above — it wouldn't re-invalidate on its own — so a paused replay
      // would otherwise freeze the whole render loop ~420ms after the last
      // real state change, making the free camera unmovable while paused.
      if (
        pausedSnapshot.cameraViewMode !== "free" &&
        !dirty &&
        now > renderUntil
      ) {
        return;
      }
    }

    accumulatedDelta += delta;
    const frameInterval =
      quality === "extreme"
        ? EXTREME_FRAME_INTERVAL_MS
        : quality === "fluid"
          ? FLUID_FRAME_INTERVAL_MS
          : activeTargetFps === 60
            ? HIGH_FRAME_INTERVAL_MS
            : BASE_FRAME_INTERVAL_MS;
    // RAF timestamps rarely land exactly on the nominal interval. The small
    // tolerance prevents a 30/60 FPS target from accidentally rendering slower.
    if (now - lastRenderedAt < frameInterval - FRAME_DEADLINE_TOLERANCE_MS) {
      return;
    }

    lastRenderedAt = now;
    const cpuStartedAt = frameProfiler.begin();
    let frameProfile: ReturnType<typeof frameProfiler.end>;
    try {
      originalRenderFrame(accumulatedDelta);
    } finally {
      frameProfile = frameProfiler.end(cpuStartedAt);
    }
    measuredCpuMs =
      measuredCpuMs === null
        ? frameProfile.cpuMs
        : measuredCpuMs * 0.72 + frameProfile.cpuMs * 0.28;
    if (frameProfile.gpuMs !== null) {
      measuredGpuMs =
        measuredGpuMs === null
          ? frameProfile.gpuMs
          : measuredGpuMs * 0.72 + frameProfile.gpuMs * 0.28;
    }
    const completedAt = performance.now();
    if (playing && previousRenderedAt > 0) {
      const frameDuration = completedAt - previousRenderedAt;
      const heapBytes = (
        performance as Performance & {
          memory?: { usedJSHeapSize: number };
        }
      ).memory?.usedJSHeapSize;
      frameDurations[frameDurationCursor] = frameDuration;
      frameDurationCursor = (frameDurationCursor + 1) % frameDurations.length;
      frameDurationCount = Math.min(
        frameDurations.length,
        frameDurationCount + 1,
      );
      if (frameDuration > 50) {
        slowFrames += 1;
        const gcDetected =
          heapBytes !== undefined &&
          previousHeapBytes !== null &&
          previousHeapBytes - heapBytes > 4 * 1024 * 1024;
        if (gcDetected) stutterCause = "gc";
        else if (
          frameProfile.cpuMs > 28 &&
          (frameProfile.gpuMs ?? 0) > 28
        ) {
          stutterCause = "mixed";
        } else if ((frameProfile.gpuMs ?? 0) > 28) stutterCause = "gpu";
        else stutterCause = "cpu";
      }
      previousHeapBytes = heapBytes ?? previousHeapBytes;
    }
    previousRenderedAt = playing ? completedAt : 0;
    accumulatedDelta = 0;
    dirty = false;
    renderedFrames += 1;
    scheduleShaderWarmup();

    const sampleDuration = now - sampleStartedAt;
    if (playing && sampleDuration >= 1200) {
      const fps = (renderedFrames * 1000) / sampleDuration;
      measuredFps = fps;
      if (frameDurationCount) {
        const durations = Array.from(
          frameDurations.subarray(0, frameDurationCount),
        ).sort((left, right) => left - right);
        const p99Index = Math.min(
          durations.length - 1,
          Math.floor(durations.length * 0.99),
        );
        measuredFpsLow1 = 1000 / Math.max(0.001, durations[p99Index]);
      }
      updateAdaptiveResolution(fps);
      updateAutomaticLod(fps);
      updateFrameRateTarget(fps);
      collectCalibrationSample(fps);
      publishTelemetry();
      sampleStartedAt = now;
      renderedFrames = 0;
    }
  };

  const onControlsChange = () => invalidate();
  player.controls.addEventListener("change", onControlsChange);
  const onRecalibrate = () => {
    clearDeviceProfile(profileKey);
    deviceProfile = null;
    calibrationSamples = [];
    calibrationStatus =
      quality === "auto" && playing ? "calibrating" : "pending";
    if (quality === "auto") {
      autoPlayingScale = scaleForPixels(viewport, AUTO_PLAYING_PIXELS, 0.35);
      applyLod("high");
      applyStadiumLod("full");
      applyShadows(false, true);
      applyResolution();
      invalidate();
    }
    publishTelemetry();
  };
  viewport.addEventListener(RECALIBRATE_DEVICE_EVENT, onRecalibrate);
  viewport.addEventListener(INVALIDATE_RENDER_EVENT, invalidate);

  const resizeObserver = new ResizeObserver(() => {
    if (quality === "fluid") {
      fluidPlayingScale = scaleForPixels(viewport, FLUID_PLAYING_PIXELS);
    }
    if (quality === "auto") {
      autoPlayingScale = scaleForPixels(viewport, AUTO_PLAYING_PIXELS, 0.35);
    }
    applyResolution();
    invalidate();
  });
  resizeObserver.observe(viewport);
  overlayPlugin?.setEnabled(settings.nameTags);
  boostTrailsPlugin?.setEnabled(settings.boostTrails);
  viewport.dataset.renderNameTags = settings.nameTags ? "on" : "off";
  viewport.dataset.renderBoostTrails = settings.boostTrails
    ? "culled-instanced"
    : "off";
  setQuality(initialQuality);

  return {
    invalidate,
    setQuality,
    setAdvancedSettings(nextSettings) {
      settings = nextSettings;
      overlayPlugin?.setEnabled(settings.nameTags);
      boostTrailsPlugin?.setEnabled(settings.boostTrails);
      viewport.dataset.renderNameTags = settings.nameTags ? "on" : "off";
      viewport.dataset.renderBoostTrails = settings.boostTrails
        ? "culled-instanced"
        : "off";
      applyLod(lodLevel);
      applyStadiumLod(requestedStadiumLod);
      applyShadows(requestedShadows, requestedShadowsAutomatic);
      applyPostProcessing();
      applyResolution();
      invalidate();
      publishTelemetry();
    },
    dispose() {
      resizeObserver.disconnect();
      player.controls.removeEventListener("change", onControlsChange);
      viewport.removeEventListener(RECALIBRATE_DEVICE_EVENT, onRecalibrate);
      viewport.removeEventListener(INVALIDATE_RENDER_EVENT, invalidate);
      if (shaderIdleHandle !== null) {
        window.cancelIdleCallback(shaderIdleHandle);
      }
      if (shaderTimeoutHandle !== null) {
        globalThis.clearTimeout(shaderTimeoutHandle);
      }
      player.renderFrame = originalRenderFrame;
      frameProfiler.dispose();
      delete viewport.dataset.renderFps;
      delete viewport.dataset.renderFpsLow1;
      delete viewport.dataset.renderSlowFrames;
      delete viewport.dataset.renderStutterCause;
      delete viewport.dataset.renderScale;
      delete viewport.dataset.renderQuality;
      delete viewport.dataset.renderState;
      delete viewport.dataset.renderTargetFps;
      delete viewport.dataset.renderWidth;
      delete viewport.dataset.renderHeight;
      delete viewport.dataset.renderLod;
      delete viewport.dataset.renderShadows;
      delete viewport.dataset.renderStadium;
      delete viewport.dataset.renderGpu;
      delete viewport.dataset.renderGpuMode;
      delete viewport.dataset.renderDrawCalls;
      delete viewport.dataset.renderTriangles;
      delete viewport.dataset.renderStadiumBatches;
      delete viewport.dataset.renderBatchedMeshes;
      delete viewport.dataset.renderBoostCulling;
      delete viewport.dataset.renderMaterialLod;
      delete viewport.dataset.renderBoostTrails;
      delete viewport.dataset.renderNameTags;
      delete viewport.dataset.renderCpuMs;
      delete viewport.dataset.renderGpuMs;
      delete viewport.dataset.renderBottleneck;
      delete viewport.dataset.renderGpuProfiler;
      delete viewport.dataset.renderCalibration;
      delete viewport.dataset.renderCalibrationProgress;
      delete viewport.dataset.renderDeviceProfileDpr;
      delete viewport.dataset.renderShaderCache;
    },
  };
}
