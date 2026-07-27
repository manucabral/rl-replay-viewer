import type {
  ReplayLoadProgress,
  ReplayModel,
} from "@rlrml/player";
import type { BinaryMotionDescriptor } from "./binaryMotion";

interface ParseReplayOptions {
  onProgress?: (progress: ReplayLoadProgress) => void;
  reportEveryNFrames?: number;
}

export interface SerializedReplayLoadResult {
  replayBuffer: ArrayBuffer;
  motionBuffer: ArrayBuffer;
  motionDescriptorBuffer: ArrayBuffer;
}

export interface ParsedReplayLoadResult {
  replay: ReplayModel;
  motionBuffer: ArrayBuffer;
  motionDescriptor: BinaryMotionDescriptor;
}

export function deserializeReplay({
  replayBuffer,
  motionBuffer,
  motionDescriptorBuffer,
}: SerializedReplayLoadResult): ParsedReplayLoadResult {
  const decoder = new TextDecoder();
  const replay = JSON.parse(
    decoder.decode(new Uint8Array(replayBuffer)),
  ) as ReplayModel;
  const motionDescriptor = JSON.parse(
    decoder.decode(new Uint8Array(motionDescriptorBuffer)),
  ) as BinaryMotionDescriptor;
  return { replay, motionBuffer, motionDescriptor };
}

export function parseReplayBuffersInWorker(
  bytes: Uint8Array,
  options: ParseReplayOptions = {},
): Promise<SerializedReplayLoadResult> {
  return new Promise<SerializedReplayLoadResult>((resolve, reject) => {
    const worker = new Worker(new URL("../workers/replay.worker.ts", import.meta.url), {
      type: "module",
    });
    const finish = () => worker.terminate();
    worker.onmessage = (event) => {
      const message = event.data as {
        type: "progress" | "done" | "error";
        progress?: ReplayLoadProgress;
        replayBuffer?: ArrayBuffer;
        motionBuffer?: ArrayBuffer;
        motionDescriptorBuffer?: ArrayBuffer;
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
        finish();
        reject(new Error(message.error ?? "Replay worker failed"));
        return;
      }
      if (message.type === "done") {
        finish();
        if (
          message.replayBuffer &&
          message.motionBuffer &&
          message.motionDescriptorBuffer
        ) {
          resolve({
            replayBuffer: message.replayBuffer,
            motionBuffer: message.motionBuffer,
            motionDescriptorBuffer: message.motionDescriptorBuffer,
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
      finish();
      reject(new Error(event.message || "Replay worker failed"));
    };
    const transferable = bytes.slice();
    worker.postMessage(
      {
        type: "load",
        bytes: transferable.buffer,
        reportEveryNFrames: options.reportEveryNFrames ?? 400,
      },
      [transferable.buffer],
    );
  });
}

export async function parseReplayInWorker(
  bytes: Uint8Array,
  options: ParseReplayOptions = {},
): Promise<ParsedReplayLoadResult> {
  return deserializeReplay(await parseReplayBuffersInWorker(bytes, options));
}
