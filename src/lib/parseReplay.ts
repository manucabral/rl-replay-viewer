import type {
  ReplayLoadProgress,
  ReplayModel,
} from "@rlrml/player";
import type { BinaryMotionDescriptor } from "./binaryMotion";
import type { ReplayAnalysisDataset } from "./binaryMotion";

export interface ParseReplayOptions {
  onProgress?: (progress: ReplayLoadProgress) => void;
  reportEveryNFrames?: number;
  signal?: AbortSignal;
}

function abortError(): DOMException {
  return new DOMException("Replay parsing was aborted", "AbortError");
}

let reusableWorker: Worker | null = null;
let reusableWorkerBusy = false;

function createReplayWorker(): Worker {
  return new Worker(new URL("../workers/replay.worker.ts", import.meta.url), {
    type: "module",
  });
}

export function warmReplayWorker(): void {
  reusableWorker ??= createReplayWorker();
}

export function disposeReplayWorker(): void {
  reusableWorker?.terminate();
  reusableWorker = null;
  reusableWorkerBusy = false;
}

function acquireReplayWorker(): { worker: Worker; reusable: boolean } {
  warmReplayWorker();
  if (!reusableWorkerBusy) {
    reusableWorkerBusy = true;
    return { worker: reusableWorker!, reusable: true };
  }
  return { worker: createReplayWorker(), reusable: false };
}

export interface SerializedReplayLoadResult {
  replayBuffer: ArrayBuffer;
  motionBuffer: ArrayBuffer;
  motionDescriptorBuffer: ArrayBuffer;
  analysisDataset?: ReplayAnalysisDataset;
}

export interface ParsedReplayLoadResult {
  replay: ReplayModel;
  motionBuffer: ArrayBuffer;
  motionDescriptor: BinaryMotionDescriptor;
  analysisDataset?: ReplayAnalysisDataset;
}

export function deserializeReplay({
  replayBuffer,
  motionBuffer,
  motionDescriptorBuffer,
  analysisDataset,
}: SerializedReplayLoadResult): ParsedReplayLoadResult {
  const decoder = new TextDecoder();
  const replay = JSON.parse(
    decoder.decode(new Uint8Array(replayBuffer)),
  ) as ReplayModel;
  const motionDescriptor = JSON.parse(
    decoder.decode(new Uint8Array(motionDescriptorBuffer)),
  ) as BinaryMotionDescriptor;
  return { replay, motionBuffer, motionDescriptor, analysisDataset };
}

/**
 * Only needed to persist a parse result to IndexedDB (which stores raw
 * bytes and uses byteLength for LRU accounting). Call this from a deferred
 * cache-write path, never on the critical path to first frame — a fresh
 * worker parse already yields a `ParsedReplayLoadResult` with no JSON step.
 */
export function serializeReplayForCache(
  parsed: ParsedReplayLoadResult,
): SerializedReplayLoadResult {
  const encoder = new TextEncoder();
  return {
    replayBuffer: encoder.encode(JSON.stringify(parsed.replay)).buffer,
    motionBuffer: parsed.motionBuffer,
    motionDescriptorBuffer: encoder.encode(
      JSON.stringify(parsed.motionDescriptor),
    ).buffer,
    analysisDataset: parsed.analysisDataset,
  };
}

export function parseReplayInWorker(
  bytes: Uint8Array,
  options: ParseReplayOptions = {},
): Promise<ParsedReplayLoadResult> {
  return new Promise<ParsedReplayLoadResult>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(abortError());
      return;
    }

    const { worker, reusable } = acquireReplayWorker();
    let finished = false;
    const finish = (terminate = false) => {
      if (finished) return false;
      finished = true;
      options.signal?.removeEventListener("abort", onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      if (reusable) {
        reusableWorkerBusy = false;
        if (terminate) disposeReplayWorker();
      } else {
        worker.terminate();
      }
      return true;
    };
    const onAbort = () => {
      if (finish(true)) reject(abortError());
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event) => {
      if (finished) return;
      const message = event.data as {
        type: "progress" | "done" | "error";
        progress?: ReplayLoadProgress;
        replay?: ReplayModel;
        motionBuffer?: ArrayBuffer;
        motionDescriptor?: BinaryMotionDescriptor;
        analysisDataset?: ReplayAnalysisDataset;
        error?: string;
      };
      if (message.type === "progress" && message.progress) {
        options.onProgress?.({
          ...message.progress,
          stage: message.progress.stage ?? "processing",
        });
        return;
      }
      if (message.type === "error") {
        finish(true);
        reject(new Error(message.error ?? "Replay worker failed"));
        return;
      }
      if (message.type === "done") {
        const complete = Boolean(
          message.replay && message.motionBuffer && message.motionDescriptor,
        );
        finish(!complete);
        if (message.replay && message.motionBuffer && message.motionDescriptor) {
          resolve({
            replay: message.replay,
            motionBuffer: message.motionBuffer,
            motionDescriptor: message.motionDescriptor,
            analysisDataset: message.analysisDataset,
          });
        } else {
          // Otherwise this hangs forever: no branch above resolves, rejects,
          // or terminates the worker, so the UI stays stuck loading and the
          // worker leaks.
          reject(new Error("Replay worker returned an incomplete result"));
        }
      }
    };
    worker.onerror = (event) => {
      if (finished) return;
      finish(true);
      reject(new Error(event.message || "Replay worker failed"));
    };
    // A foreground load owns this byte array, so transfer its backing buffer
    // directly whenever possible instead of allocating a second full replay.
    const transferable =
      bytes.buffer instanceof ArrayBuffer &&
      bytes.byteOffset === 0 &&
      bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.slice().buffer;
    worker.postMessage(
      {
        type: "load",
        bytes: transferable,
        reportEveryNFrames: options.reportEveryNFrames ?? 400,
      },
      [transferable],
    );
  });
}
