import type { WebGLRenderer } from "three";

export type RenderBottleneck = "gpu" | "cpu" | "mixed" | "balanced" | "unknown";

interface TimerQueryExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export interface FrameProfileSample {
  cpuMs: number;
  gpuMs: number | null;
}

export interface FrameProfiler {
  begin: () => number;
  end: (cpuStartedAt: number) => FrameProfileSample;
  dispose: () => void;
  supported: boolean;
}

export function classifyRenderBottleneck(
  cpuMs: number | null,
  gpuMs: number | null,
): RenderBottleneck {
  if (cpuMs === null && gpuMs === null) return "unknown";
  if (gpuMs === null) return (cpuMs ?? 0) > 24 ? "cpu" : "unknown";
  if (cpuMs === null) return gpuMs > 24 ? "gpu" : "unknown";
  if (cpuMs > 20 && gpuMs > 20) return "mixed";
  if (gpuMs > 10 && gpuMs > cpuMs * 1.25) return "gpu";
  if (cpuMs > 10 && cpuMs > gpuMs * 1.25) return "cpu";
  return "balanced";
}

/**
 * Samples EXT_disjoint_timer_query asynchronously. Query results are polled
 * several frames later, so profiling never stalls the render loop.
 */
export function createFrameProfiler(renderer: WebGLRenderer): FrameProfiler {
  const gl = renderer.getContext();
  const isWebGl2 =
    typeof WebGL2RenderingContext !== "undefined" &&
    gl instanceof WebGL2RenderingContext;
  const extension = isWebGl2
    ? (gl.getExtension(
        "EXT_disjoint_timer_query_webgl2",
      ) as TimerQueryExtension | null)
    : null;
  const context = isWebGl2 ? (gl as WebGL2RenderingContext) : null;
  const pending: WebGLQuery[] = [];
  let active: WebGLQuery | null = null;
  let latestGpuMs: number | null = null;
  let frame = 0;

  const poll = () => {
    if (!context || !extension || pending.length === 0) return;
    const query = pending[0];
    const available = context.getQueryParameter(
      query,
      context.QUERY_RESULT_AVAILABLE,
    ) as boolean;
    if (!available) return;
    pending.shift();
    const disjoint = context.getParameter(extension.GPU_DISJOINT_EXT) as boolean;
    if (!disjoint) {
      const nanoseconds = context.getQueryParameter(
        query,
        context.QUERY_RESULT,
      ) as number;
      latestGpuMs = nanoseconds / 1_000_000;
    }
    context.deleteQuery(query);
  };

  return {
    supported: Boolean(context && extension),
    begin() {
      poll();
      frame += 1;
      if (context && extension && frame % 6 === 0 && pending.length < 3) {
        active = context.createQuery();
        if (active) context.beginQuery(extension.TIME_ELAPSED_EXT, active);
      }
      return performance.now();
    },
    end(cpuStartedAt) {
      const cpuMs = performance.now() - cpuStartedAt;
      if (context && extension && active) {
        context.endQuery(extension.TIME_ELAPSED_EXT);
        pending.push(active);
        active = null;
      }
      poll();
      return { cpuMs, gpuMs: latestGpuMs };
    },
    dispose() {
      if (!context || !extension) return;
      if (active) {
        context.endQuery(extension.TIME_ELAPSED_EXT);
        context.deleteQuery(active);
        active = null;
      }
      for (const query of pending) context.deleteQuery(query);
      pending.length = 0;
    },
  };
}
