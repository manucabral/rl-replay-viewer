import { parseReplayInWorker, type ParsedReplayLoadResult } from "../../lib/parseReplay";
import {
  hasCachedReplay,
  replayCacheKey,
  scheduleReplayCacheWrite,
} from "../../lib/replayCache";
import { assertReplayFile, getReplayFile } from "../../lib/replays";
import type { ReplayListItem } from "../../types";
import { replayAbortError } from "./abort";

export type ReplayPreloadStatus = "preloading" | "ready" | "error";

export interface ReplayPreloadTask {
  promise: Promise<ParsedReplayLoadResult | null>;
  start: () => void;
  cancel: () => void;
}

interface CreateReplayPreloadTaskOptions {
  onStart: () => void;
  onStatus: (status: ReplayPreloadStatus) => void;
  onError: (error: unknown) => void;
}

export function createReplayPreloadTask(
  item: ReplayListItem,
  { onStart, onStatus, onError }: CreateReplayPreloadTaskOptions,
): ReplayPreloadTask {
  const controller = new AbortController();
  let started = false;
  let idleHandle: ReturnType<typeof globalThis.setTimeout> | number | null = null;
  let resolvePromise!: (parsed: ParsedReplayLoadResult | null) => void;
  let rejectPromise!: (error: unknown) => void;
  const promise = new Promise<ParsedReplayLoadResult | null>(
    (resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    },
  );

  const clearIdleHandle = () => {
    if (idleHandle === null) return;
    const idleWindow = window as Window & {
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof idleWindow.cancelIdleCallback === "function") {
      idleWindow.cancelIdleCallback(idleHandle as number);
    } else {
      globalThis.clearTimeout(idleHandle);
    }
    idleHandle = null;
  };

  const task: ReplayPreloadTask = {
    promise,
    start: () => {
      if (started) return;
      started = true;
      clearIdleHandle();
      onStart();
      void (async () => {
        try {
          if (controller.signal.aborted) throw replayAbortError();
          const cacheKey = replayCacheKey(item.id);
          if (await hasCachedReplay(cacheKey)) {
            onStatus("ready");
            resolvePromise(null);
            return;
          }
          if (controller.signal.aborted) throw replayAbortError();
          onStatus("preloading");
          const file = await getReplayFile(item);
          assertReplayFile(file);
          const bytes = new Uint8Array(await file.arrayBuffer());
          const parsed = await parseReplayInWorker(bytes, {
            reportEveryNFrames: 800,
            signal: controller.signal,
          });
          scheduleReplayCacheWrite(cacheKey, parsed);
          onStatus("ready");
          resolvePromise(parsed);
        } catch (error) {
          onError(error);
          rejectPromise(error);
        }
      })();
    },
    cancel: () => {
      controller.abort();
      task.start();
    },
  };

  const idleWindow = window as Window & {
    requestIdleCallback?: (
      callback: IdleRequestCallback,
      options?: IdleRequestOptions,
    ) => number;
  };
  if (typeof idleWindow.requestIdleCallback === "function") {
    idleHandle = idleWindow.requestIdleCallback(task.start, { timeout: 2500 });
  } else {
    idleHandle = globalThis.setTimeout(task.start, 800);
  }
  return task;
}
