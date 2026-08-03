import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disposeReplayWorker,
  parseReplayInWorker,
  warmReplayWorker,
} from "./parseReplay";

class ControlledWorker {
  static instances: ControlledWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn();

  constructor() {
    ControlledWorker.instances.push(this);
  }

  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

describe("replay worker parsing", () => {
  beforeEach(() => {
    ControlledWorker.instances = [];
    vi.stubGlobal("Worker", ControlledWorker);
  });

  afterEach(() => {
    disposeReplayWorker();
    vi.unstubAllGlobals();
  });

  it("warms and reuses one worker across successful parses", async () => {
    warmReplayWorker();
    const worker = ControlledWorker.instances[0];
    const first = parseReplayInWorker(new Uint8Array([1]));
    worker.emit({
      type: "done",
      replay: {},
      motionBuffer: new ArrayBuffer(1),
      motionDescriptor: {},
    });
    await first;

    const second = parseReplayInWorker(new Uint8Array([2]));
    expect(ControlledWorker.instances).toHaveLength(1);
    worker.emit({
      type: "done",
      replay: {},
      motionBuffer: new ArrayBuffer(1),
      motionDescriptor: {},
    });
    await second;
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("rejects an already-aborted parse without creating a worker", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      parseReplayInWorker(new Uint8Array([1]), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(ControlledWorker.instances).toHaveLength(0);
  });

  it("terminates exactly once when an active parse is cancelled", async () => {
    const controller = new AbortController();
    const parsing = parseReplayInWorker(new Uint8Array([1, 2]), {
      signal: controller.signal,
    });
    const worker = ControlledWorker.instances[0];

    controller.abort();
    controller.abort();

    await expect(parsing).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
  });

  it("transfers a complete replay buffer without copying it", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    void parseReplayInWorker(bytes);
    const worker = ControlledWorker.instances[0];

    expect(worker.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ bytes: bytes.buffer }),
      [bytes.buffer],
    );
  });

  it("preserves the analysis dataset returned by the worker", async () => {
    const parsing = parseReplayInWorker(new Uint8Array([1]));
    const worker = ControlledWorker.instances[0];
    const analysisDataset = {
      duration: 1,
      ball: new Float32Array([0, 1, 2, 3, 4]),
      ballStride: 5 as const,
      players: [],
    };
    worker.emit({
      type: "done",
      replay: {},
      motionBuffer: new ArrayBuffer(1),
      motionDescriptor: {},
      analysisDataset,
    });

    await expect(parsing).resolves.toMatchObject({ analysisDataset });
  });

  it("rejects and terminates an incomplete worker result", async () => {
    const parsing = parseReplayInWorker(new Uint8Array([1]));
    const worker = ControlledWorker.instances[0];
    worker.emit({ type: "done", replay: {} });

    await expect(parsing).rejects.toThrow("incomplete result");
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("preserves real worker errors", async () => {
    const parsing = parseReplayInWorker(new Uint8Array([1]));
    const worker = ControlledWorker.instances[0];
    worker.emit({ type: "error", error: "decoder exploded" });

    await expect(parsing).rejects.toThrow("decoder exploded");
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
