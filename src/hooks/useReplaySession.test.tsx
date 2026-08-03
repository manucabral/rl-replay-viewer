import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReplayListItem } from "../types";
import { DEFAULT_ADVANCED_RENDER_SETTINGS } from "../lib/renderSettings";

const mocks = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  parse: vi.fn(),
  createdPlayers: [] as FakePlayer[],
  playerQueue: [] as FakePlayer[],
  replace: vi.fn(),
  installDispose: vi.fn(),
  getCached: vi.fn(async (key: string) => mocks.cache.get(key) ?? null),
  scheduleCacheWrite: vi.fn((key: string, value: unknown) => {
    mocks.cache.set(key, value);
  }),
}));

vi.mock("../lib/replayCache", () => ({
  replayCacheKey: (id: string) => id,
  hasCachedReplay: vi.fn(async (key: string) => mocks.cache.has(key)),
  getCachedReplayBuffers: mocks.getCached,
  setCachedReplayBuffers: vi.fn(async (key: string, value: unknown) => {
    mocks.cache.set(key, value);
  }),
  scheduleReplayCacheWrite: mocks.scheduleCacheWrite,
}));

vi.mock("../lib/parseReplay", () => ({
  parseReplayInWorker: mocks.parse,
  // The mocked cache layer below stores whatever `scheduleReplayCacheWrite`
  // is given without serializing it, so a "cache hit" in this test harness
  // already carries an already-parsed shape — deserializing it is a no-op.
  deserializeReplay: (parsed: unknown) => parsed,
}));

vi.mock("../lib/replayMetadata", () => ({
  getReplayMetadata: (_meta: unknown, item: ReplayListItem) => ({
    title: item.name,
    map: "Test",
    mode: "Test",
    date: "Today",
    season: null,
    ownerPlayerName: null,
  }),
}));

vi.mock("../lib/playerPerformance", () => ({
  installPlayerPerformanceController: vi.fn(() => ({
    dispose: mocks.installDispose,
    invalidate: vi.fn(),
    setQuality: vi.fn(),
    setAdvancedSettings: vi.fn(),
  })),
}));

vi.mock("../lib/replayRuntime", () => ({
  prepareRuntimeReplay: vi.fn((parsed: ReturnType<typeof parsedReplay>) => ({
    adapter: {},
    analysis: { duration: parsed.replay.duration, players: [], ball: [] },
  })),
  createRuntimePlayer: vi.fn(() => {
    const player = mocks.playerQueue.shift();
    if (!player) throw new Error("No controlled player queued");
    mocks.createdPlayers.push(player);
    return player;
  }),
  replaceRuntimeReplay: mocks.replace,
  loadRuntimeEnhancer: vi.fn(async () => vi.fn()),
}));

import { useReplaySession } from "./useReplaySession";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function parsedReplay(id: number) {
  return {
    replay: { duration: id, frames: [], timelineEvents: [], marker: id },
    motionBuffer: new Uint8Array([1]).buffer,
    motionDescriptor: {
      rawMeta: {},
      sourceFrameJsonBytes: 1,
      ball: { count: 1 },
      players: [],
    },
  };
}

function replayItem(id: number): ReplayListItem {
  const bytes = new Uint8Array([id]);
  const file = {
    name: `${id}.replay`,
    size: 1,
    lastModified: id,
    arrayBuffer: async () => bytes.buffer.slice(0),
  } as File;
  return {
    id: String(id),
    name: file.name,
    size: 1,
    lastModified: id,
    source: { kind: "file", file },
  };
}

class FakePlayer {
  ready: Promise<void>;
  replayId = 0;
  destroy = vi.fn();
  subscribe = vi.fn(() => vi.fn());
  getPlugins = vi.fn(() => []);
  getSnapshot = vi.fn(() => ({
    currentTime: 0,
    duration: 1,
    frameIndex: 0,
    playing: false,
    speed: 1,
    cameraViewMode: "free",
    attachedPlayerId: null,
    ballCamEnabled: false,
    cameraDistanceScale: 1,
  }));

  constructor(ready: Promise<void> = Promise.resolve()) {
    this.ready = ready;
  }
}

function renderSession() {
  const viewport = document.createElement("div");
  document.body.append(viewport);
  const viewportRef = { current: viewport };
  return {
    viewport,
    hook: renderHook(() =>
      useReplaySession(viewportRef, "auto", DEFAULT_ADVANCED_RENDER_SETTINGS),
    ),
  };
}

describe("useReplaySession lifecycle", () => {
  beforeEach(() => {
    mocks.cache.clear();
    mocks.parse.mockReset().mockImplementation(async (bytes: Uint8Array) =>
      parsedReplay(bytes[0]),
    );
    mocks.createdPlayers.length = 0;
    mocks.playerQueue.length = 0;
    mocks.replace.mockReset().mockImplementation(
      async (player: FakePlayer, _prepared: unknown, replay: { marker: number }) => {
        player.replayId = replay.marker;
      },
    );
    mocks.installDispose.mockReset();
    document.body.replaceChildren();
  });

  it("keeps only B when A is superseded while its player is becoming ready", async () => {
    const readyA = deferred();
    const playerA = new FakePlayer(readyA.promise);
    const playerB = new FakePlayer();
    mocks.playerQueue.push(playerA, playerB);
    const { hook, viewport } = renderSession();

    let loadA!: Promise<void>;
    act(() => {
      loadA = hook.result.current.loadReplay(replayItem(1));
    });
    await waitFor(() => expect(mocks.createdPlayers).toEqual([playerA]));
    let loadB!: Promise<void>;
    act(() => {
      loadB = hook.result.current.loadReplay(replayItem(2));
    });
    readyA.resolve();
    await act(async () => Promise.all([loadA, loadB]));

    expect(playerA.destroy).toHaveBeenCalledTimes(1);
    expect(playerB.destroy).not.toHaveBeenCalled();
    expect(hook.result.current.player.current).toBe(playerB);
    expect(
      (hook.result.current.session?.replay as unknown as { marker: number }).marker,
    ).toBe(2);
    expect(hook.result.current.session?.loadMetrics).toMatchObject({
      source: "worker",
      fileBytes: 1,
      motionBytes: 1,
    });
    expect(viewport.dataset.loadSource).toBe("worker");
  });

  it("clear during mounting destroys the candidate and publishes no session", async () => {
    const ready = deferred();
    const player = new FakePlayer(ready.promise);
    mocks.playerQueue.push(player);
    const { hook } = renderSession();
    let loading!: Promise<void>;
    act(() => {
      loading = hook.result.current.loadReplay(replayItem(3));
    });
    await waitFor(() => expect(mocks.createdPlayers).toHaveLength(1));
    act(() => hook.result.current.clear());
    ready.resolve();
    await act(async () => loading);
    await waitFor(() => expect(player.destroy).toHaveBeenCalledTimes(1));

    expect(hook.result.current.player.current).toBeNull();
    expect(hook.result.current.session).toBeNull();
    expect(hook.result.current.loadState.status).toBe("idle");
  });

  it("disposes the current player after a failed replacement", async () => {
    const player = new FakePlayer();
    mocks.playerQueue.push(player);
    const { hook } = renderSession();
    await act(async () => hook.result.current.loadReplay(replayItem(4)));
    mocks.replace.mockRejectedValueOnce(new Error("replacement failed"));

    await act(async () => hook.result.current.loadReplay(replayItem(5)));

    expect(player.destroy).toHaveBeenCalledTimes(1);
    expect(hook.result.current.player.current).toBeNull();
    expect(hook.result.current.loadState).toMatchObject({
      status: "error",
      error: "replacement failed",
    });
  });

  it("destroys an in-flight candidate on unmount", async () => {
    const ready = deferred();
    const player = new FakePlayer(ready.promise);
    mocks.playerQueue.push(player);
    const { hook } = renderSession();
    const playerRef = hook.result.current.player;
    let loading!: Promise<void>;
    act(() => {
      loading = hook.result.current.loadReplay(replayItem(6));
    });
    await waitFor(() => expect(mocks.createdPlayers).toHaveLength(1));
    hook.unmount();
    ready.resolve();
    await loading;
    await waitFor(() => expect(player.destroy).toHaveBeenCalledTimes(1));
    expect(playerRef.current).toBeNull();
  });
});

describe("useReplaySession preloading", () => {
  beforeEach(() => {
    mocks.cache.clear();
    mocks.parse.mockReset().mockImplementation(async (bytes: Uint8Array) =>
      parsedReplay(bytes[0]),
    );
    mocks.playerQueue.length = 0;
    mocks.createdPlayers.length = 0;
    mocks.replace.mockReset();
    mocks.getCached.mockClear();
    mocks.scheduleCacheWrite.mockClear();
    vi.stubGlobal("requestIdleCallback", vi.fn(() => 77));
    vi.stubGlobal("cancelIdleCallback", vi.fn());
  });

  it("promotes and reuses an idle preload immediately on selection", async () => {
    const player = new FakePlayer();
    mocks.playerQueue.push(player);
    const { hook } = renderSession();
    const item = replayItem(7);
    act(() => {
      void hook.result.current.preloadReplay(item);
    });
    expect(mocks.parse).not.toHaveBeenCalled();

    await act(async () => hook.result.current.loadReplay(item));

    expect(cancelIdleCallback).toHaveBeenCalledWith(77);
    expect(mocks.parse).toHaveBeenCalledTimes(1);
    expect(mocks.getCached).not.toHaveBeenCalled();
    expect(mocks.scheduleCacheWrite).toHaveBeenCalledTimes(1);
    expect(hook.result.current.loadState.status).toBe("ready");
  });

  it("removes a failed preload task so it can be retried", async () => {
    const idleCallbacks: IdleRequestCallback[] = [];
    vi.stubGlobal(
      "requestIdleCallback",
      vi.fn((callback: IdleRequestCallback) => {
        idleCallbacks.push(callback);
        return idleCallbacks.length;
      }),
    );
    mocks.parse
      .mockRejectedValueOnce(new Error("bad speculative parse"))
      .mockResolvedValueOnce(parsedReplay(8));
    const { hook } = renderSession();
    const item = replayItem(8);
    let first!: Promise<void>;
    act(() => {
      first = hook.result.current.preloadReplay(item);
      idleCallbacks[0]({ didTimeout: false, timeRemaining: () => 10 });
    });
    await act(async () => first);

    let second!: Promise<void>;
    act(() => {
      second = hook.result.current.preloadReplay(item);
      idleCallbacks[1]({ didTimeout: false, timeRemaining: () => 10 });
    });
    await act(async () => second);

    expect(mocks.parse).toHaveBeenCalledTimes(2);
    expect(hook.result.current.preloadStates["8"]).toBe("ready");
  });
});
