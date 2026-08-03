import type { ReplayPlayer } from "@rlrml/player";
import type { AdvancedRenderSettings, RenderQuality } from "../types";
import type { AutomaticLodPlugin, LodLevel } from "./automaticLod";
import type { NearbyShadowsPlugin } from "./nearbyShadows";
import type { StadiumLodLevel, StadiumLodPlugin } from "./stadiumLod";
import type { AdaptivePlayerOverlayPlugin } from "./adaptivePlayerOverlay";
import type { MaterialLodPlugin } from "./materialLod";
import type { ContactShadowsPlugin } from "./contactShadows";
import type { AdaptiveEffectsPlugin } from "./adaptiveEffects";
import {
  assessGpuBudget,
  type GpuBudgetLevel,
} from "./gpuBudget";
import { estimateSceneGpuBytes } from "./gpuMemory";
import type {
  AntialiasingMode,
  PostProcessingPlugin,
} from "./postProcessing";
import { INVALIDATE_RENDER_EVENT } from "./renderInvalidation";
export { INVALIDATE_RENDER_EVENT } from "./renderInvalidation";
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
import {
  adaptiveAntialiasingMode,
  AUTO_PLAYING_PIXELS,
  BASE_FRAME_INTERVAL_MS,
  CALIBRATION_SAMPLE_COUNT,
  classifyGpuRenderer,
  EXTREME_PAUSED_PIXELS,
  EXTREME_PLAYING_PIXELS,
  FLUID_PAUSED_PIXELS,
  FLUID_PLAYING_PIXELS,
  FRAME_DEADLINE_TOLERANCE_MS,
  fullHdRenderScale,
  HIGH_FPS_CLIMB_SAMPLES,
  HIGH_FPS_DROP_SAMPLES,
  minimumFrameRateTarget,
  performanceAntialiasingMode,
  renderFrameIntervalMs,
  scaleForPixels,
  TRANSITION_RENDER_MS,
  ULTRA_FPS_CLIMB_FRAME_COST_MS,
  ULTRA_FPS_DROP_FRAME_COST_MS,
  ULTRA_FPS_MIN_REFRESH,
  type FrameRateTarget,
} from "../runtime/performance/policy";
import { precompileReplayShaders } from "../runtime/performance/shaderWarmup";
import {
  PERFORMANCE_TELEMETRY_EVENT,
  RECALIBRATE_DEVICE_EVENT,
  type CalibrationStatus,
  type PerformanceTelemetry,
  type PlayerPerformanceController,
  type ShaderCacheStatus,
} from "../runtime/performance/types";

export {
  adaptiveAntialiasingMode,
  classifyGpuRenderer,
  fullHdRenderScale,
  minimumFrameRateTarget,
  performanceAntialiasingMode,
  PERFORMANCE_TELEMETRY_EVENT,
  precompileReplayShaders,
  RECALIBRATE_DEVICE_EVENT,
  renderFrameIntervalMs,
};
export type {
  FrameRateTarget,
  PerformanceTelemetry,
  PlayerPerformanceController,
};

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
  let lodLevel: LodLevel =
    initialQuality === "extreme"
      ? "extreme"
      : initialQuality === "auto"
        ? "medium"
        : "high";
  let healthyLodSamples = 0;
  let stadiumLod: StadiumLodLevel =
    initialQuality === "extreme"
      ? "minimal"
      : initialQuality === "auto"
        ? "reduced"
        : "full";
  let shadowsEnabled = initialQuality === "max";
  let lowShadowSamples = 0;
  let healthyShadowSamples = 0;
  let poorStadiumSamples = 0;
  let healthyStadiumSamples = 0;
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
  let shaderWarmupSignature = "";
  let shaderIdleHandle: number | null = null;
  let shaderTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const frameProfiler = createFrameProfiler(player.renderer);
  let measuredCpuMs: number | null = null;
  let measuredGpuMs: number | null = null;
  let requestedStadiumLod: StadiumLodLevel = stadiumLod;
  let requestedShadows = initialQuality === "max";
  let requestedShadowsAutomatic = false;
  let activeTargetFps: FrameRateTarget = minimumFrameRateTarget(
    settings.highFrameRate,
    gpuMode,
  );
  let highRefreshRejected = false;
  let highRefreshBaselineFps: number | null = null;
  let highFpsClimbSamples = 0;
  let highFpsDropSamples = 0;
  let antialiasingReduced = false;
  let antialiasingPoorSamples = 0;
  let antialiasingHealthySamples = 0;
  let appliedAntialiasingMode: AntialiasingMode | null = null;
  let resolutionPoorSamples = 0;
  let resolutionHealthySamples = 0;
  let gpuBudgetLevel: GpuBudgetLevel = "healthy";
  let gpuBudgetScore = 0;
  let gpuEstimatedBytes = 0;
  let lastGpuMemoryScanAt = Number.NEGATIVE_INFINITY;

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
  const materialPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "material-lod") as
    | MaterialLodPlugin
    | undefined;
  const postProcessingPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "post-processing") as
    | PostProcessingPlugin
    | undefined;
  const effectsPlugin = player
    .getPlugins()
    .find((plugin) => plugin.id === "adaptive-effects") as
    | AdaptiveEffectsPlugin
    | undefined;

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
    const preferred = adaptiveAntialiasingMode(
      quality,
      gpuMode,
      deviceProfile?.lod,
    );
    const nextMode = performanceAntialiasingMode(
      preferred,
      activeTargetFps,
      antialiasingReduced || gpuBudgetLevel === "critical",
    );
    if (nextMode === appliedAntialiasingMode) return;
    appliedAntialiasingMode = nextMode;
    postProcessingPlugin?.setAntialiasing(nextMode);
    viewport.dataset.renderAntialiasingAdaptive = nextMode;
    dirty = true;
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
    // Contact blobs and shadow maps describe the same occlusion. Never draw
    // both systems for the same frame.
    contactShadowsPlugin?.setEnabled(
      !shadowsEnabled && settings.shadows !== "off",
    );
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
      shadowsPlugin?.setLevel(nextLevel);
      effectsPlugin?.setLevel(nextLevel);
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
  shadowsPlugin?.setLevel(lodLevel);
  effectsPlugin?.setLevel(lodLevel);
  materialPlugin?.setLevel(
    settings.materials === "auto" ? lodLevel : settings.materials,
  );
  viewport.dataset.renderLod = lodLevel;
  viewport.dataset.renderMaterialLod =
    settings.materials === "auto" ? lodLevel : settings.materials;

  const publishTelemetry = () => {
    const canvas = player.renderer.domElement;
    const batchStats = stadiumPlugin?.getBatchStats() ?? {
      sourceMeshes: 0,
      batches: 0,
      instances: 0,
      savedDrawCalls: 0,
    };
    const gpuRenderTargets = player.getPlugins().reduce((total, plugin) => {
      const stats = (
        plugin as typeof plugin & {
          getGpuResourceStats?: () => { renderTargets?: number };
        }
      ).getGpuResourceStats?.();
      return total + (stats?.renderTargets ?? 0);
    }, 0);
    const budget = assessGpuBudget({
      textures: player.renderer.info.memory.textures,
      geometries: player.renderer.info.memory.geometries,
      renderTargets: gpuRenderTargets,
      drawCalls: player.renderer.info.render.calls,
      triangles: player.renderer.info.render.triangles,
      softwareRenderer: gpuMode === "software",
    });
    const previousGpuBudgetLevel = gpuBudgetLevel;
    gpuBudgetLevel = budget.level;
    gpuBudgetScore = budget.score;
    const now = performance.now();
    if (
      !playing &&
      (now - lastGpuMemoryScanAt >= 4000 || gpuEstimatedBytes === 0)
    ) {
      lastGpuMemoryScanAt = now;
      gpuEstimatedBytes = estimateSceneGpuBytes(
        player.scene,
        canvas.width * canvas.height * 8 * gpuRenderTargets,
      );
    }
    if (previousGpuBudgetLevel !== gpuBudgetLevel) applyPostProcessing();
    const effectStats = effectsPlugin?.getStats() ?? { emitted: 0, skipped: 0 };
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
      stadiumInstances: batchStats.instances,
      stadiumDrawCallsSaved: batchStats.savedDrawCalls,
      cpuMs: measuredCpuMs,
      gpuMs: measuredGpuMs,
      bottleneck: classifyRenderBottleneck(measuredCpuMs, measuredGpuMs),
      gpuProfilerSupported: frameProfiler.supported,
      gpuTextures: player.renderer.info.memory.textures,
      gpuGeometries: player.renderer.info.memory.geometries,
      gpuRenderTargets,
      gpuBudget: gpuBudgetLevel,
      gpuBudgetScore,
      gpuEstimatedBytes,
      particleEmissionsSkipped: effectStats.skipped,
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
    viewport.dataset.renderStadiumInstances = String(telemetry.stadiumInstances);
    viewport.dataset.renderStadiumDrawCallsSaved = String(
      telemetry.stadiumDrawCallsSaved,
    );
    viewport.dataset.renderCpuMs =
      telemetry.cpuMs === null ? "" : telemetry.cpuMs.toFixed(1);
    viewport.dataset.renderGpuMs =
      telemetry.gpuMs === null ? "" : telemetry.gpuMs.toFixed(1);
    viewport.dataset.renderBottleneck = telemetry.bottleneck;
    viewport.dataset.renderGpuProfiler = telemetry.gpuProfilerSupported
      ? "supported"
      : "unsupported";
    viewport.dataset.renderGpuTextures = String(telemetry.gpuTextures);
    viewport.dataset.renderGpuGeometries = String(telemetry.gpuGeometries);
    viewport.dataset.renderGpuTargets = String(telemetry.gpuRenderTargets);
    viewport.dataset.renderGpuBudget = telemetry.gpuBudget;
    viewport.dataset.renderGpuBudgetScore = String(telemetry.gpuBudgetScore);
    viewport.dataset.renderGpuEstimatedBytes = String(
      telemetry.gpuEstimatedBytes,
    );
    viewport.dataset.renderParticleSkips = String(
      telemetry.particleEmissionsSkipped,
    );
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
    resolutionPoorSamples = 0;
    resolutionHealthySamples = 0;
    activeTargetFps = minimumFrameRateTarget(settings.highFrameRate, gpuMode);
    highRefreshRejected = false;
    highRefreshBaselineFps = null;
    highFpsClimbSamples = 0;
    highFpsDropSamples = 0;
    antialiasingReduced = false;
    antialiasingPoorSamples = 0;
    antialiasingHealthySamples = 0;
    applyLod(
      quality === "extreme"
        ? "extreme"
        : quality === "auto"
          ? (deviceProfile?.lod ?? "medium")
          : "high",
    );
    applyStadiumLod(
      quality === "extreme"
        ? "minimal"
        : quality === "auto"
          ? (deviceProfile?.stadium ?? "reduced")
          : "full",
    );
    applyShadows(
      quality === "max" ||
        (quality === "auto" && Boolean(deviceProfile?.shadows)),
      quality === "auto",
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
    const signature = [
      player.renderer.info.memory.geometries,
      player.renderer.info.memory.textures,
      player.scene.children.length,
    ].join(":");
    if (
      playing ||
      shaderWarmupScheduled ||
      (shaderCache === "ready" && signature === shaderWarmupSignature) ||
      (shaderCache === "unsupported" && signature === shaderWarmupSignature)
    ) {
      return;
    }
    shaderWarmupScheduled = true;
    const warmup = async () => {
      shaderIdleHandle = null;
      shaderTimeoutHandle = null;
      if (playing) {
        shaderWarmupScheduled = false;
        return;
      }
      shaderCache = "warming";
      publishTelemetry();
      try {
        const result = await precompileReplayShaders(
          player,
          materialPlugin,
          () => !playing,
        );
        shaderCache = result === "cancelled" ? "idle" : result;
        if (result !== "cancelled") shaderWarmupSignature = signature;
      } catch {
        shaderCache = "error";
      } finally {
        shaderWarmupScheduled = false;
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
    // Scale the original 30-FPS thresholds to the active target so Fluid and
    // Auto lower resolution based on headroom relative to the active FPS tier.
    const fpsScale =
      (activeTargetFps === 120
        ? (highRefreshBaselineFps ?? 120)
        : activeTargetFps) / 30;
    if (quality === "max") return;
    if (quality !== "fluid" && quality !== "auto") return;
    const isAuto = quality === "auto";
    const previousScale = isAuto ? autoPlayingScale : fluidPlayingScale;
    const gpuPressure = measuredGpuMs ?? 0;
    let nextScale = previousScale;
    const criticalPressure =
      fps < (isAuto ? 25 : 23) * fpsScale ||
      gpuPressure > 28 ||
      gpuBudgetLevel === "critical";
    const healthy =
      fps > 29 * fpsScale &&
      (!isAuto || gpuPressure < 20) &&
      gpuBudgetLevel === "healthy";
    if (criticalPressure) {
      resolutionPoorSamples += 1;
      resolutionHealthySamples = 0;
      if (resolutionPoorSamples >= 2 || gpuBudgetLevel === "critical") {
        nextScale = Math.max(0.3, previousScale * 0.9);
        resolutionPoorSamples = 0;
      }
    } else if (isAuto && (fps < 28 * fpsScale || gpuPressure > 23)) {
      resolutionPoorSamples += 1;
      resolutionHealthySamples = 0;
      if (resolutionPoorSamples >= 3) {
        nextScale = Math.max(0.3, previousScale * 0.96);
        resolutionPoorSamples = 0;
      }
    } else if (healthy) {
      resolutionHealthySamples += 1;
      resolutionPoorSamples = 0;
      if (resolutionHealthySamples >= 4) {
        nextScale = Math.min(1, previousScale * 1.04);
        resolutionHealthySamples = 0;
      }
    } else {
      resolutionPoorSamples = 0;
      resolutionHealthySamples = 0;
    }
    if (isAuto) autoPlayingScale = nextScale;
    else fluidPlayingScale = nextScale;
    if (Math.abs(previousScale - nextScale) >= 0.01) {
      applyResolution();
    }
  };

  const updateAutomaticLod = (fps: number) => {
    if (!playing) return;
    // These thresholds were tuned against 30 FPS; scale them to whichever
    // target is active so every quality preset responds correctly up to 120 FPS.
    const fpsScale =
      (activeTargetFps === 120
        ? (highRefreshBaselineFps ?? 120)
        : activeTargetFps) / 30;
    if (quality === "max") {
      // Max is a fidelity preset, not an adaptive one: keep every field mesh
      // and the original PBR materials. Only the expensive shadow map may be
      // suspended when frame time collapses.
      applyLod("medium");
      applyStadiumLod("reduced");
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
      if (gpuBudgetLevel === "critical") {
        healthyLodSamples = 0;
        applyShadows(false, true);
        applyLod("low");
        applyStadiumLod("minimal");
        return;
      }
      if (gpuBudgetLevel === "constrained") {
        healthyLodSamples = 0;
        applyShadows(false, true);
        applyLod("medium");
        applyStadiumLod("reduced");
        return;
      }
      if (fps < 18 * fpsScale || (measuredGpuMs ?? 0) > 31) {
        healthyLodSamples = 0;
        applyShadows(false, true);
        applyLod("low");
        applyStadiumLod("minimal");
        return;
      }
      if (fps < 25 * fpsScale || (measuredGpuMs ?? 0) > 24) {
        healthyLodSamples = 0;
        applyShadows(false, true);
        applyLod("medium");
        applyStadiumLod("reduced");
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
    if (fps < 18 * fpsScale) {
      healthyLodSamples = 0;
      applyLod("low");
      applyStadiumLod("minimal");
      return;
    }
    if (fps < 24 * fpsScale) {
      healthyLodSamples = 0;
      if (lodLevel === "high") applyLod("medium");
      applyStadiumLod("reduced");
      return;
    }
    if (fps > 28 * fpsScale) {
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
   * capped at 30 FPS. Every accelerated preset may target 120 FPS and never
   * falls below a 60 FPS cadence; quality adapts instead of skipping RAFs.
   */
  const updateFrameRateTarget = (fps: number): boolean => {
    if (!playing) return false;
    const previousTarget = activeTargetFps;
    const eligible = settings.highFrameRate && gpuMode !== "software";
    if (!eligible) {
      if (activeTargetFps !== 30) activeTargetFps = 30;
      highFpsClimbSamples = 0;
      highFpsDropSamples = 0;
      return false;
    }
    const framePressure = Math.max(measuredCpuMs ?? 0, measuredGpuMs ?? 0);
    if (activeTargetFps === 30) {
      highFpsDropSamples = 0;
      activeTargetFps = 60;
      highFpsClimbSamples = 0;
    } else if (activeTargetFps === 60) {
      // A 30 FPS gate on a 50 Hz display renders every second RAF: exactly
      // 25 FPS. Keep accelerated playback at one render per available refresh
      // and let resolution, LOD, effects and AA absorb sustained pressure.
      highFpsDropSamples = 0;
      if (
        !highRefreshRejected &&
        fps >= 57 &&
        framePressure > 0 &&
        framePressure < ULTRA_FPS_CLIMB_FRAME_COST_MS
      ) {
        highFpsClimbSamples += 1;
        if (highFpsClimbSamples >= HIGH_FPS_CLIMB_SAMPLES) {
          activeTargetFps = 120;
          highFpsClimbSamples = 0;
        }
      } else {
        highFpsClimbSamples = 0;
      }
    } else {
      highFpsClimbSamples = 0;
      if (
        fps < ULTRA_FPS_MIN_REFRESH &&
        framePressure < ULTRA_FPS_CLIMB_FRAME_COST_MS
      ) {
        // RAF is display-bound near 60 Hz; remember this so we do not probe
        // 120 FPS repeatedly and create periodic pacing changes.
        highRefreshRejected = true;
        highRefreshBaselineFps = null;
        activeTargetFps = 60;
        highFpsDropSamples = 0;
      } else if (
        fps < ULTRA_FPS_MIN_REFRESH ||
        framePressure > ULTRA_FPS_DROP_FRAME_COST_MS
      ) {
        highFpsDropSamples += 1;
        if (highFpsDropSamples >= HIGH_FPS_DROP_SAMPLES) {
          activeTargetFps = 60;
          highRefreshBaselineFps = null;
          highFpsDropSamples = 0;
        }
      } else {
        highFpsDropSamples = 0;
        highRefreshBaselineFps ??= Math.min(120, fps);
      }
    }
    if (activeTargetFps !== previousTarget) applyPostProcessing();
    return activeTargetFps > previousTarget;
  };

  const updateAdaptiveAntialiasing = (fps: number) => {
    if (!playing || !postProcessingPlugin) return;
    const effectiveTarget =
      activeTargetFps === 120
        ? (highRefreshBaselineFps ?? 120)
        : activeTargetFps;
    const gpuPressure = measuredGpuMs;
    const highRefresh = effectiveTarget > 60;
    const poor =
      gpuBudgetLevel === "critical" ||
      (gpuPressure !== null &&
        (gpuPressure > (highRefresh ? 8 : 13) ||
          fps < effectiveTarget * (highRefresh ? 0.84 : 0.86)));
    const healthy =
      gpuBudgetLevel === "healthy" &&
      (gpuPressure === null || gpuPressure < (highRefresh ? 5.5 : 9.5)) &&
      fps >= effectiveTarget * 0.93;

    if (poor) {
      antialiasingPoorSamples += 1;
      antialiasingHealthySamples = 0;
      if (antialiasingPoorSamples >= 2 && !antialiasingReduced) {
        antialiasingReduced = true;
        antialiasingPoorSamples = 0;
        applyPostProcessing();
      }
    } else if (healthy) {
      antialiasingHealthySamples += 1;
      antialiasingPoorSamples = 0;
      if (antialiasingHealthySamples >= 5 && antialiasingReduced) {
        antialiasingReduced = false;
        antialiasingHealthySamples = 0;
        applyPostProcessing();
      }
    } else {
      antialiasingPoorSamples = 0;
      antialiasingHealthySamples = 0;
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
            : quality === "auto"
              ? (deviceProfile?.lod ?? "medium")
              : "high",
        );
        applyStadiumLod(
          quality === "extreme"
            ? "minimal"
            : quality === "auto"
              ? (deviceProfile?.stadium ?? "reduced")
              : "full",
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
    const frameInterval = renderFrameIntervalMs(activeTargetFps);
    // RAF timestamps rarely land exactly on the nominal interval. The small
    // tolerance prevents a 30/60/120 FPS target from rendering slower.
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
      const raisedFrameRate = updateFrameRateTarget(fps);
      shadowsPlugin?.setGpuFrameTime(
        measuredGpuMs,
        activeTargetFps === 120
          ? (highRefreshBaselineFps ?? 120)
          : activeTargetFps,
      );
      updateAdaptiveAntialiasing(fps);
      if (!raisedFrameRate) {
        updateAdaptiveResolution(fps);
        updateAutomaticLod(fps);
      }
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
  effectsPlugin?.setEnabled(settings.boostTrails);
  viewport.dataset.renderNameTags = settings.nameTags ? "on" : "off";
  viewport.dataset.renderBoostTrails = settings.boostTrails
    ? "adaptive"
    : "off";
  setQuality(initialQuality);

  return {
    invalidate,
    setQuality,
    setAdvancedSettings(nextSettings) {
      settings = nextSettings;
      const minimumTarget = minimumFrameRateTarget(
        settings.highFrameRate,
        gpuMode,
      );
      if (minimumTarget === 30 || activeTargetFps === 30) {
        activeTargetFps = minimumTarget;
        highRefreshRejected = false;
        highRefreshBaselineFps = null;
        highFpsClimbSamples = 0;
        highFpsDropSamples = 0;
      }
      overlayPlugin?.setEnabled(settings.nameTags);
      effectsPlugin?.setEnabled(settings.boostTrails);
      viewport.dataset.renderNameTags = settings.nameTags ? "on" : "off";
      viewport.dataset.renderBoostTrails = settings.boostTrails
        ? "adaptive"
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
      delete viewport.dataset.renderStadiumInstances;
      delete viewport.dataset.renderStadiumDrawCallsSaved;
      delete viewport.dataset.renderMaterialLod;
      delete viewport.dataset.renderBoostTrails;
      delete viewport.dataset.renderNameTags;
      delete viewport.dataset.renderCpuMs;
      delete viewport.dataset.renderGpuMs;
      delete viewport.dataset.renderBottleneck;
      delete viewport.dataset.renderGpuProfiler;
      delete viewport.dataset.renderGpuTextures;
      delete viewport.dataset.renderGpuGeometries;
      delete viewport.dataset.renderGpuTargets;
      delete viewport.dataset.renderGpuBudget;
      delete viewport.dataset.renderGpuBudgetScore;
      delete viewport.dataset.renderGpuEstimatedBytes;
      delete viewport.dataset.renderParticleSkips;
      delete viewport.dataset.renderCalibration;
      delete viewport.dataset.renderCalibrationProgress;
      delete viewport.dataset.renderDeviceProfileDpr;
      delete viewport.dataset.renderShaderCache;
      delete viewport.dataset.renderAntialiasingAdaptive;
    },
  };
}
