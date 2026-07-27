import { memo, useEffect, useState, type RefObject } from "react";
import {
  PERFORMANCE_TELEMETRY_EVENT,
  type PerformanceTelemetry as Telemetry,
} from "../lib/playerPerformance";
import type { RenderQuality } from "../types";
import type { LodLevel } from "../lib/automaticLod";
import type { StadiumLodLevel } from "../lib/stadiumLod";

interface PerformanceTelemetryProps {
  quality: RenderQuality;
  viewportRef: RefObject<HTMLDivElement | null>;
  expanded: boolean;
}

function readTelemetry(
  viewport: HTMLDivElement,
  quality: RenderQuality,
): Telemetry {
  const fps = Number(viewport.dataset.renderFps);
  return {
    fps: Number.isFinite(fps) && fps > 0 ? fps : null,
    fpsLow1: Number(viewport.dataset.renderFpsLow1) || null,
    slowFrames: Number(viewport.dataset.renderSlowFrames) || 0,
    stutterCause:
      (viewport.dataset
        .renderStutterCause as Telemetry["stutterCause"]) || "none",
    width: Number(viewport.dataset.renderWidth) || 0,
    height: Number(viewport.dataset.renderHeight) || 0,
    quality,
    scale: Number(viewport.dataset.renderScale) || 0,
    state: viewport.dataset.renderState === "live" ? "live" : "standby",
    targetFps: Number(viewport.dataset.renderTargetFps) === 60 ? 60 : 30,
    lod: (viewport.dataset.renderLod as LodLevel) || "high",
    stadiumLod:
      (viewport.dataset.renderStadium as StadiumLodLevel) || "full",
    shadows: (viewport.dataset.renderShadows as Telemetry["shadows"]) || "off",
    gpu: viewport.dataset.renderGpu || "",
    gpuMode:
      (viewport.dataset.renderGpuMode as Telemetry["gpuMode"]) || "unknown",
    drawCalls: Number(viewport.dataset.renderDrawCalls) || 0,
    triangles: Number(viewport.dataset.renderTriangles) || 0,
    stadiumBatches: Number(viewport.dataset.renderStadiumBatches) || 0,
    batchedMeshes: Number(viewport.dataset.renderBatchedMeshes) || 0,
    cpuMs: Number(viewport.dataset.renderCpuMs) || null,
    gpuMs: Number(viewport.dataset.renderGpuMs) || null,
    bottleneck:
      (viewport.dataset.renderBottleneck as Telemetry["bottleneck"]) ||
      "unknown",
    gpuProfilerSupported:
      viewport.dataset.renderGpuProfiler === "supported",
    calibrationStatus:
      (viewport.dataset.renderCalibration as Telemetry["calibrationStatus"]) ||
      "pending",
    calibrationProgress:
      Number(viewport.dataset.renderCalibrationProgress) || 0,
    deviceProfileDpr:
      Number(viewport.dataset.renderDeviceProfileDpr) || null,
    shaderCache:
      (viewport.dataset.renderShaderCache as Telemetry["shaderCache"]) ||
      "idle",
  };
}

function compactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(value);
}

function gpuLabel(gpu: string): string {
  return gpu
    .replace(/^ANGLE \(/, "")
    .replace(/\s+Direct3D.*$/i, "")
    .replace(/\)$/, "")
    .trim();
}

export const PerformanceTelemetry = memo(function PerformanceTelemetry({
  quality,
  viewportRef,
  expanded,
}: PerformanceTelemetryProps) {
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    setTelemetry(readTelemetry(viewport, quality));
    const onTelemetry = (event: Event) => {
      setTelemetry((event as CustomEvent<Telemetry>).detail);
    };
    viewport.addEventListener(PERFORMANCE_TELEMETRY_EVENT, onTelemetry);
    return () =>
      viewport.removeEventListener(PERFORMANCE_TELEMETRY_EVENT, onTelemetry);
  }, [quality, viewportRef]);

  const fpsLabel =
    telemetry?.state === "standby"
      ? "IDLE"
      : telemetry?.fps
        ? Math.round(telemetry.fps).toString()
        : "··";
  const scaleLabel = telemetry?.scale
    ? `${Math.round(telemetry.scale * 100)}%`
    : "··";
  const resolutionLabel =
    telemetry?.width && telemetry.height
      ? `${telemetry.width}×${telemetry.height}`
      : "··×··";
  const bottleneckLabel = {
    gpu: "GPU",
    cpu: "CPU",
    mixed: "MIXED",
    balanced: "OK",
    unknown: "N/A",
  }[telemetry?.bottleneck ?? "unknown"];

  return (
    <aside
      className={`performance-telemetry${expanded ? " is-expanded" : ""}`}
      aria-label="Render diagnostics"
    >
      <div className="performance-telemetry__head">
        <span
          className={`performance-telemetry__pulse${
            telemetry?.state === "live" ? " is-live" : ""
          }`}
        />
        <strong>RENDER</strong>
        <small>
          {fpsLabel} / {telemetry?.targetFps ?? 30} · {scaleLabel}
          {viewportRef.current?.dataset.motionFormat === "float32"
            ? " · BIN"
            : ""}
        </small>
      </div>
      <div className="performance-telemetry__grid">
        <div>
          <span>FPS</span>
          <strong>{fpsLabel}</strong>
          <small>
            / {telemetry?.targetFps ?? 30}
          </small>
        </div>
        <div>
          <span>SCALE</span>
          <strong>{scaleLabel}</strong>
          <small>
            {quality === "extreme" ? "MIN" : "AUTO"}
          </small>
        </div>
        <div>
          <span>BUFFER</span>
          <strong>{resolutionLabel}</strong>
          <small>WEBGL</small>
        </div>
      </div>
      <div className="performance-telemetry__details">
        <span
          className={`performance-telemetry__gpu is-${
            telemetry?.gpuMode ?? "unknown"
          }`}
          title={telemetry?.gpu || "GPU not identified"}
        >
          GPU {gpuLabel(telemetry?.gpu || "") || "N/A"}
        </span>
        <span>CALLS {telemetry?.drawCalls ?? 0}</span>
        <span>TRIS {compactNumber(telemetry?.triangles ?? 0)}</span>
        <span title={`${telemetry?.batchedMeshes ?? 0} batched meshes`}>
          BAT {telemetry?.stadiumBatches ?? 0}
        </span>
        <span>
          SH {telemetry?.shadows === "near" ? "AUTO" : "OFF"}
        </span>
      </div>
      <div className="performance-telemetry__profiler">
        <span>
          CPU{" "}
          <strong>
            {telemetry?.cpuMs ? telemetry.cpuMs.toFixed(1) : "··"} ms
          </strong>
        </span>
        <span>
          GPU{" "}
          <strong>
            {telemetry?.gpuMs ? telemetry.gpuMs.toFixed(1) : "··"} ms
          </strong>
        </span>
        <span className={`is-${telemetry?.bottleneck ?? "unknown"}`}>
          LIMIT <strong>{bottleneckLabel}</strong>
        </span>
      </div>
      <div className="performance-telemetry__pacing">
        <span>
          1% LOW{" "}
          <strong>
            {telemetry?.fpsLow1 ? Math.round(telemetry.fpsLow1) : "··"} FPS
          </strong>
        </span>
        <span>
          STUTTERS <strong>{telemetry?.slowFrames ?? 0}</strong>
        </span>
        <span className={`is-${telemetry?.stutterCause ?? "none"}`}>
          CAUSE{" "}
          <strong>
            {(telemetry?.stutterCause ?? "none").toUpperCase()}
          </strong>
        </span>
      </div>
      <div className="performance-telemetry__calibration">
        <span>
          PROFILE{" "}
          <strong>
            {telemetry?.calibrationStatus === "ready"
              ? `READY · DPR ${telemetry.deviceProfileDpr?.toFixed(2)}`
              : telemetry?.calibrationStatus === "calibrating"
                ? `CALIBRATING ${Math.round(
                    telemetry.calibrationProgress * 100,
                  )}%`
                : "ON PLAYBACK"}
          </strong>
        </span>
        <span>
          SHADERS{" "}
          <strong>
            {telemetry?.shaderCache === "ready"
              ? "CACHE READY"
              : telemetry?.shaderCache === "warming"
                ? "WARMING UP"
                : telemetry?.shaderCache === "error"
                  ? "UNAVAILABLE"
                  : "PENDING"}
          </strong>
        </span>
      </div>
    </aside>
  );
});
