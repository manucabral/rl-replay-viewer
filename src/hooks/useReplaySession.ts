import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PlayerSnapshot,
  ReplayLoadProgress,
  ReplayModel,
  ReplayPlayer,
} from "@rlrml/player";
import {
  getCachedReplayBuffers,
  replayCacheKey,
  scheduleReplayCacheWrite,
} from "../lib/replayCache";
import { getReplayMetadata } from "../lib/replayMetadata";
import { assertReplayFile, getReplayFile } from "../lib/replays";
import {
  deserializeReplay,
  parseReplayInWorker,
  type ParsedReplayLoadResult,
} from "../lib/parseReplay";
import {
  installPlayerPerformanceController,
  type PlayerPerformanceController,
} from "../lib/playerPerformance";
import { withTimeout } from "../lib/asyncTimeout";
import {
  publishReplayLoadMetrics,
  publishVisualEnhancementMetrics,
  usedHeapBytes,
} from "../lib/replayLoadMetrics";
import type {
  RenderQuality,
  AdvancedRenderSettings,
  ReplayListItem,
  ReplayLoadState,
  ReplaySession,
  ReplayLoadMetrics,
} from "../types";
import {
  EMPTY_TACTICAL_ANALYSIS,
  type TacticalAnalysis,
} from "../lib/tacticalAnalysis";
import {
  EMPTY_POST_MATCH_REPORT,
  type PostMatchReport,
} from "../lib/postMatchReport";
import {
  EMPTY_ROTATION_ANALYSIS,
  type RotationAnalysis,
} from "../lib/rotationAnalysis";
import { isAbortError, replayAbortError } from "../runtime/session/abort";
import {
  createReplayPreloadTask,
  type ReplayPreloadTask,
  type ReplayPreloadStatus,
} from "../runtime/session/preloadTask";
import {
  disposeReplayPlayer,
  enqueuePlayerMutation,
} from "../runtime/session/playerLifecycle";

const EMPTY_LOAD_STATE: ReplayLoadState = {
  status: "idle",
  progress: null,
  error: null,
};
const PLAYER_READY_TIMEOUT_MS = 45_000;
const REPLAY_REPLACE_TIMEOUT_MS = 30_000;

function initialSnapshot(replay: ReplayModel): PlayerSnapshot {
  return {
    currentTime: 0,
    duration: replay.duration,
    frameIndex: 0,
    activeMetadata: null,
    playing: false,
    speed: 1,
    cameraDistanceScale: 1,
    customCameraSettings: null,
    cameraViewMode: "free",
    attachedPlayerId: null,
    ballCamEnabled: false,
    boostMeterEnabled: false,
    boostPickupAnimationEnabled: true,
    hitboxWireframesEnabled: false,
    hitboxOnlyModeEnabled: false,
    skipPostGoalTransitionsEnabled: true,
    skipKickoffsEnabled: false,
  };
}

export function useReplaySession(
  viewportRef: React.RefObject<HTMLDivElement | null>,
  quality: RenderQuality,
  advancedSettings: AdvancedRenderSettings,
) {
  const [loadState, setLoadState] = useState<ReplayLoadState>(EMPTY_LOAD_STATE);
  const [session, setSession] = useState<ReplaySession | null>(null);
  const playerRef = useRef<ReplayPlayer | null>(null);
  const playerMutationRef = useRef<Promise<unknown>>(Promise.resolve());
  const selectedItemRef = useRef<ReplayListItem | null>(null);
  const generationRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const performanceControllerRef =
    useRef<PlayerPerformanceController | null>(null);
  const preloadTasksRef = useRef(new Map<string, ReplayPreloadTask>());
  const [preloadStates, setPreloadStates] = useState<
    Record<string, ReplayPreloadStatus>
  >({});

  const disposeCurrentPlayer = useCallback(async () => {
    await disposeReplayPlayer({
      player: playerRef,
      mutation: playerMutationRef,
      unsubscribe: unsubscribeRef,
      performanceController: performanceControllerRef,
      viewport: viewportRef,
    });
  }, [viewportRef]);

  const cancelPreloads = useCallback((exceptId?: string) => {
    for (const [id, task] of preloadTasksRef.current) {
      if (id !== exceptId) task.cancel();
    }
  }, []);

  const cancelPreload = useCallback((id: string) => {
    preloadTasksRef.current.get(id)?.cancel();
  }, []);

  const clear = useCallback(() => {
    generationRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    selectedItemRef.current = null;
    cancelPreloads();
    void disposeCurrentPlayer();
    setSession(null);
    setLoadState(EMPTY_LOAD_STATE);
  }, [cancelPreloads, disposeCurrentPlayer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      loadAbortRef.current?.abort();
      cancelPreloads();
      void disposeCurrentPlayer();
    };
  }, [cancelPreloads, disposeCurrentPlayer]);

  useEffect(() => {
    performanceControllerRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    performanceControllerRef.current?.setAdvancedSettings(advancedSettings);
  }, [advancedSettings]);

  const preloadReplay = useCallback(
    (item: ReplayListItem): Promise<void> => {
      const existing = preloadTasksRef.current.get(item.id);
      if (existing) return existing.promise.then(() => {}, () => {});
      const task = createReplayPreloadTask(item, {
        onStart: () => cancelPreloads(item.id),
        onStatus: (status) => {
          if (!mountedRef.current) return;
          setPreloadStates((current) => ({ ...current, [item.id]: status }));
        },
        onError: (error) => {
          preloadTasksRef.current.delete(item.id);
          if (!mountedRef.current || isAbortError(error)) return;
          setPreloadStates((current) => ({
            ...current,
            [item.id]: "error",
          }));
        },
      });
      preloadTasksRef.current.set(item.id, task);
      return task.promise.then(() => {}, () => {});
    },
    [cancelPreloads],
  );

  const loadReplay = useCallback(
    async (item: ReplayListItem) => {
      selectedItemRef.current = item;
      const startedAt = performance.now();
      const initialHeapBytes = usedHeapBytes();
      let readingMs = 0;
      let cacheMs = 0;
      let parsingMs = 0;
      let runtimeImportMs = 0;
      let preparingMs = 0;
      let mountingMs = 0;
      let source: ReplayLoadMetrics["source"] = "worker";
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      cancelPreloads(item.id);
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      if (!playerRef.current) setSession(null);
      setLoadState({ status: "reading", progress: null, error: null });

      try {
        const readingStartedAt = performance.now();
        const file = await getReplayFile(item);
        assertReplayFile(file);
        readingMs = performance.now() - readingStartedAt;
        if (controller.signal.aborted || generation !== generationRef.current) {
          throw replayAbortError();
        }

        // The core runtime remains unreachable until a valid replay is chosen.
        // Visual fidelity plugins are a second dynamic phase after the canvas
        // is interactive.
        const runtimeStartedAt = performance.now();
        let runtimeLoadedAt = runtimeStartedAt;
        const runtimePromise = import("../lib/replayRuntime").then((runtime) => {
          runtimeLoadedAt = performance.now();
          return runtime;
        });
        const cacheKey = replayCacheKey(item.id);
        const pendingPreload = preloadTasksRef.current.get(item.id);
        const cacheStartedAt = performance.now();
        pendingPreload?.start();
        let preloadedReplay: ParsedReplayLoadResult | null = null;
        if (pendingPreload) {
          try {
            preloadedReplay = await pendingPreload.promise;
          } catch (error) {
            if (isAbortError(error)) throw error;
            // A failed speculative parse is retried as the foreground load.
          }
        }
        const cachedSerialized = preloadedReplay
          ? null
          : await getCachedReplayBuffers(cacheKey);
        cacheMs = performance.now() - cacheStartedAt;
        if (preloadedReplay) source = "preload";
        else if (cachedSerialized) source = "cache";
        if (controller.signal.aborted || generation !== generationRef.current) {
          throw replayAbortError();
        }

        setLoadState({ status: "loading-engine", progress: null, error: null });
        let latestProgress: ReplayLoadProgress | null = null;
        let parsed: ParsedReplayLoadResult;
        if (preloadedReplay) {
          parsed = preloadedReplay;
        } else if (cachedSerialized) {
          parsed = deserializeReplay(cachedSerialized);
        } else {
          const parsingStartedAt = performance.now();
          const bytes = new Uint8Array(await file.arrayBuffer());
          setLoadState({ status: "parsing", progress: null, error: null });
          parsed = await parseReplayInWorker(bytes, {
            reportEveryNFrames: 400,
            signal: controller.signal,
            onProgress: (progress) => {
              latestProgress = progress;
              if (generation === generationRef.current) {
                setLoadState({ status: "parsing", progress, error: null });
              }
            },
          });
          parsingMs = performance.now() - parsingStartedAt;
          scheduleReplayCacheWrite(cacheKey, parsed);
        }
        const runtime = await runtimePromise;
        runtimeImportMs = runtimeLoadedAt - runtimeStartedAt;
        if (controller.signal.aborted || generation !== generationRef.current) {
          throw replayAbortError();
        }

        const preparingStartedAt = performance.now();
        const prepared = runtime.prepareRuntimeReplay(parsed);
        if (!parsed.analysisDataset && source === "cache") {
          // Upgrade compatible cache records in the background. The current
          // opening remains fast and the next one can skip dataset packing.
          parsed.analysisDataset = prepared.analysis;
          scheduleReplayCacheWrite(cacheKey, parsed);
        }
        const tactical =
          (
            parsed.replay as typeof parsed.replay & {
              tacticalAnalysis?: TacticalAnalysis;
            }
          ).tacticalAnalysis ?? EMPTY_TACTICAL_ANALYSIS;
        const report =
          (
            parsed.replay as typeof parsed.replay & {
              postMatchReport?: PostMatchReport;
            }
          ).postMatchReport ?? EMPTY_POST_MATCH_REPORT;
        const rotations =
          (
            parsed.replay as typeof parsed.replay & {
              rotationAnalysis?: RotationAnalysis;
            }
          ).rotationAnalysis ?? EMPTY_ROTATION_ANALYSIS;
        preparingMs = performance.now() - preparingStartedAt;
        const viewport = viewportRef.current;
        if (!viewport) throw new Error("Could not create the 3D viewport.");
        setLoadState({ status: "mounting", progress: latestProgress, error: null });

        const mountingStartedAt = performance.now();
        let readyPlayer: ReplayPlayer | null = null;
        const mutation = enqueuePlayerMutation(playerMutationRef, async () => {
          if (generation !== generationRef.current || controller.signal.aborted) return;
          const currentPlayer = playerRef.current;
          if (currentPlayer) {
            await withTimeout(
              runtime.replaceRuntimeReplay(
                currentPlayer,
                prepared,
                parsed.replay,
                tactical,
              ),
              REPLAY_REPLACE_TIMEOUT_MS,
              "Replay replacement",
            );
            // A stale replacement leaves the current instance alive so the
            // queued selection can reuse the same canvas and renderer.
            if (generation !== generationRef.current || controller.signal.aborted) return;
            readyPlayer = currentPlayer;
            return;
          }

          const candidate = runtime.createRuntimePlayer(
            viewport,
            prepared,
            parsed.replay,
            tactical,
          );
          try {
            await withTimeout(
              candidate.ready,
              PLAYER_READY_TIMEOUT_MS,
              "3D player startup",
              controller.signal,
            );
          } catch (error) {
            candidate.destroy();
            throw error;
          }
          if (generation !== generationRef.current || controller.signal.aborted) {
            candidate.destroy();
            return;
          }
          playerRef.current = candidate;
          readyPlayer = candidate;
        });
        await mutation;
        mountingMs = performance.now() - mountingStartedAt;
        if (!readyPlayer || generation !== generationRef.current) return;

        const player: ReplayPlayer = readyPlayer;
        const finalHeapBytes = usedHeapBytes();
        const loadMetrics: ReplayLoadMetrics = {
          startedAt,
          source,
          fileBytes: file.size,
          motionBytes: parsed.motionBuffer.byteLength,
          readingMs,
          cacheMs,
          parsingMs,
          runtimeImportMs,
          preparingMs,
          mountingMs,
          totalMs: performance.now() - startedAt,
          heapDeltaBytes:
            initialHeapBytes !== null && finalHeapBytes !== null
              ? finalHeapBytes - initialHeapBytes
              : null,
        };
        viewport.dataset.motionFormat = "float32";
        viewport.dataset.motionBytes = String(parsed.motionBuffer.byteLength);
        viewport.dataset.motionSourceBytes = String(
          parsed.motionDescriptor.sourceFrameJsonBytes,
        );
        viewport.dataset.motionSamples = String(
          parsed.motionDescriptor.ball.count +
            parsed.motionDescriptor.players.reduce(
              (total, entry) => total + entry.motion.count,
              0,
            ),
        );
        viewport.dataset.cameraLookSamples = String(
          parsed.motionDescriptor.players.reduce(
            (total, entry) => total + entry.look.count,
            0,
          ),
        );
        publishReplayLoadMetrics(viewport, loadMetrics);
        performanceControllerRef.current?.invalidate();

        let lastPublishedAt = 0;
        let lastPlaying = false;
        let lastFrame = -1;
        let lastCameraSignature = "";
        const metadata = getReplayMetadata(parsed.motionDescriptor.rawMeta, item);
        const publish = (snapshot: PlayerSnapshot) => {
          if (generation !== generationRef.current || !mountedRef.current) return;
          setSession({
            player,
            replay: parsed.replay,
            metadata,
            snapshot,
            analysis: prepared.analysis,
            tactical,
            report,
            rotations,
            loadMetrics,
          });
        };
        unsubscribeRef.current = player.subscribe((snapshot: PlayerSnapshot) => {
          const now = performance.now();
          const stateChanged =
            snapshot.playing !== lastPlaying ||
            (!snapshot.playing && snapshot.frameIndex !== lastFrame);
          const cameraSignature = [
            snapshot.cameraViewMode,
            snapshot.attachedPlayerId ?? "",
            snapshot.ballCamEnabled,
            snapshot.effectiveBallCamEnabled ?? "",
            snapshot.cameraDistanceScale,
            snapshot.speed,
          ].join(":");
          const cameraChanged = cameraSignature !== lastCameraSignature;
          if (stateChanged || cameraChanged || now - lastPublishedAt >= 250) {
            lastPublishedAt = now;
            lastPlaying = snapshot.playing;
            lastFrame = snapshot.frameIndex;
            lastCameraSignature = cameraSignature;
            publish(snapshot);
          }
        });

        publish(player.getSnapshot() ?? initialSnapshot(parsed.replay));
        setLoadState({ status: "ready", progress: null, error: null });
        viewport.dataset.renderProfile = "enhanced";
        // Cap resolution/frame rate immediately. The controller is refreshed
        // after deferred visual plugins arrive so it can control their LODs.
        performanceControllerRef.current ??=
          installPlayerPerformanceController(
            player,
            viewport,
            quality,
            advancedSettings,
          );
        const visualStartedAt = performance.now();
        void runtime
          .loadRuntimeEnhancer()
          .then((installVisualPlugins) => {
            const enhancement = enqueuePlayerMutation(
              playerMutationRef,
              async () => {
                if (
                  generation !== generationRef.current ||
                  playerRef.current !== player ||
                  !mountedRef.current
                ) {
                  return;
                }
                const needsControllerRefresh = !player
                  .getPlugins()
                  .some((plugin) => plugin.id === "analysis-overlay");
                await installVisualPlugins(
                  player,
                  prepared.analysis,
                  () =>
                    generation === generationRef.current &&
                    playerRef.current === player &&
                    mountedRef.current,
                );
                if (
                  generation !== generationRef.current ||
                  playerRef.current !== player ||
                  !mountedRef.current
                ) {
                  return;
                }
                if (needsControllerRefresh) {
                  performanceControllerRef.current?.dispose();
                  performanceControllerRef.current =
                    installPlayerPerformanceController(
                      player,
                      viewport,
                      quality,
                      advancedSettings,
                    );
                }
                performanceControllerRef.current?.setQuality(quality);
                performanceControllerRef.current?.setAdvancedSettings(advancedSettings);
                performanceControllerRef.current?.invalidate();
                publishVisualEnhancementMetrics(
                  viewport,
                  performance.now() - visualStartedAt,
                );
              },
            );
            return enhancement;
          })
          .catch((error: unknown) => {
            if (generation !== generationRef.current) return;
            viewport.dataset.visualEnhancementError =
              error instanceof Error ? error.message : "unknown";
            if (playerRef.current === player && !performanceControllerRef.current) {
              performanceControllerRef.current = installPlayerPerformanceController(
                player,
                viewport,
                quality,
                advancedSettings,
              );
            }
            console.warn("Replay visual enhancement failed", error);
          });
      } catch (error) {
        if (
          isAbortError(error) ||
          controller.signal.aborted ||
          generation !== generationRef.current
        ) {
          return;
        }
        await disposeCurrentPlayer();
        if (!mountedRef.current || generation !== generationRef.current) return;
        setSession(null);
        const message =
          error instanceof Error ? error.message : "Could not open the replay.";
        setLoadState({ status: "error", progress: null, error: message });
      }
    },
    [
      advancedSettings,
      cancelPreloads,
      disposeCurrentPlayer,
      quality,
      viewportRef,
    ],
  );

  return {
    loadState,
    session,
    player: playerRef,
    loadReplay,
    clear,
    preloadReplay,
    cancelPreload,
    preloadStates,
  };
}
