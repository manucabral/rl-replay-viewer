import type { ReplayLoadMetrics } from "../types";

interface ChromiumPerformanceMemory {
  usedJSHeapSize?: number;
}

export function usedHeapBytes(): number | null {
  const memory = (performance as Performance & {
    memory?: ChromiumPerformanceMemory;
  }).memory;
  return typeof memory?.usedJSHeapSize === "number"
    ? memory.usedJSHeapSize
    : null;
}

export function publishReplayLoadMetrics(
  viewport: HTMLDivElement,
  metrics: ReplayLoadMetrics,
): void {
  viewport.dataset.loadTotalMs = metrics.totalMs.toFixed(1);
  viewport.dataset.loadParseMs = metrics.parsingMs.toFixed(1);
  viewport.dataset.loadMountMs = metrics.mountingMs.toFixed(1);
  viewport.dataset.loadSource = metrics.source;
  if (metrics.heapDeltaBytes !== null) {
    viewport.dataset.loadHeapDeltaBytes = String(metrics.heapDeltaBytes);
  }
  if (typeof performance.measure === "function") {
    performance.measure("replay-load-total", {
      start: metrics.startedAt,
      end: metrics.startedAt + metrics.totalMs,
      detail: metrics,
    });
  }
  viewport.dispatchEvent(
    new CustomEvent<ReplayLoadMetrics>("replay-load-metrics", {
      detail: metrics,
    }),
  );
}

export function publishVisualEnhancementMetrics(
  viewport: HTMLDivElement,
  elapsedMs: number,
): void {
  viewport.dataset.visualEnhancementMs = elapsedMs.toFixed(1);
  viewport.dispatchEvent(
    new CustomEvent<number>("replay-visual-enhancement", {
      detail: elapsedMs,
    }),
  );
}
