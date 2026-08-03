import { memo, useEffect, useState, type RefObject } from "react";
import {
  PERFORMANCE_TELEMETRY_EVENT,
  type PerformanceTelemetry,
} from "../lib/playerPerformance";

interface PerformanceDiagnosticsProps {
  viewportRef: RefObject<HTMLDivElement | null>;
}

function formatMs(value: number | null) {
  return value === null ? "—" : `${value.toFixed(1)} ms`;
}

function formatMemory(bytes: number) {
  return bytes > 0 ? `~${(bytes / 1024 / 1024).toFixed(1)} MB` : "—";
}

export const PerformanceDiagnostics = memo(function PerformanceDiagnostics({
  viewportRef,
}: PerformanceDiagnosticsProps) {
  const [telemetry, setTelemetry] = useState<PerformanceTelemetry | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onTelemetry = (event: Event) => {
      setTelemetry((event as CustomEvent<PerformanceTelemetry>).detail);
    };
    viewport.addEventListener(PERFORMANCE_TELEMETRY_EVENT, onTelemetry);
    return () =>
      viewport.removeEventListener(PERFORMANCE_TELEMETRY_EVENT, onTelemetry);
  }, [viewportRef]);

  return (
    <section
      className={`performance-diagnostics${expanded ? " is-expanded" : ""}`}
      aria-label="Graphics diagnostics"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        <span>GPU</span>
        <strong>{telemetry?.fps ? `${telemetry.fps.toFixed(0)} FPS` : "WAIT"}</strong>
        <i className={`is-${telemetry?.gpuBudget ?? "healthy"}`} />
      </button>
      {expanded && telemetry ? (
        <div>
          <dl>
            <dt>Frame</dt><dd>{formatMs(telemetry.gpuMs ?? telemetry.cpuMs)}</dd>
            <dt>1% low</dt><dd>{telemetry.fpsLow1?.toFixed(0) ?? "—"} FPS</dd>
            <dt>Resolution</dt><dd>{telemetry.width}×{telemetry.height}</dd>
            <dt>Scale</dt><dd>{telemetry.scale.toFixed(2)}×</dd>
            <dt>Draw calls</dt><dd>{telemetry.drawCalls}</dd>
            <dt>Triangles</dt><dd>{telemetry.triangles.toLocaleString()}</dd>
            <dt>GPU memory est.</dt><dd>{formatMemory(telemetry.gpuEstimatedBytes)}</dd>
            <dt>Resources</dt><dd>{telemetry.gpuTextures} T · {telemetry.gpuGeometries} G · {telemetry.gpuRenderTargets} RT</dd>
            <dt>Budget</dt><dd>{telemetry.gpuBudget} · {telemetry.gpuBudgetScore}</dd>
            <dt>LOD</dt><dd>{telemetry.lod} · {telemetry.stadiumLod}</dd>
            <dt>Instanced</dt><dd>{telemetry.stadiumInstances}</dd>
            <dt>Stadium calls saved</dt><dd>{telemetry.stadiumDrawCallsSaved}</dd>
            <dt>Effects skipped</dt><dd>{telemetry.particleEmissionsSkipped}</dd>
          </dl>
          <small title={telemetry.gpu}>{telemetry.gpu || "WebGL renderer"}</small>
        </div>
      ) : null}
    </section>
  );
});
