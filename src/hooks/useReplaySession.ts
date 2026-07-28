import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PlayerSnapshot,
  ReplayLoadProgress,
  ReplayModel,
  ReplayPlayer,
} from "@rlrml/player";
import {
  getCachedReplayBuffers,
  hasCachedReplay,
  replayCacheKey,
  scheduleReplayCacheWrite,
  setCachedReplayBuffers,
} from "../lib/replayCache";
import { getReplayMetadata } from "../lib/replayMetadata";
import { assertReplayFile, getReplayFile } from "../lib/replays";
import {
  deserializeReplay,
  parseReplayBuffersInWorker,
} from "../lib/parseReplay";
import {
  installPlayerPerformanceController,
  type PlayerPerformanceController,
} from "../lib/playerPerformance";
import { createLightweightBoostPadsPlugin } from "../lib/lightweightBoostPads";
import { createAutomaticLodPlugin } from "../lib/automaticLod";
import { createNearbyShadowsPlugin } from "../lib/nearbyShadows";
import { createStadiumLodPlugin } from "../lib/stadiumLod";
import { createAdaptivePlayerOverlayPlugin } from "../lib/adaptivePlayerOverlay";
import { createMaterialLodPlugin } from "../lib/materialLod";
import { createCulledBoostTrailsPlugin } from "../lib/culledBoostTrails";
import { createCameraCollisionPlugin } from "../lib/cameraCollision";
import { createRecordedCameraLookPlugin } from "../lib/recordedCameraLook";
import { createStadiumAppearancePlugin } from "../lib/stadiumAppearance";
import { createRocketLeagueFieldPlugin } from "../lib/rocketLeagueField";
import { createBakedLightingPlugin } from "../lib/bakedLighting";
import { createCarPbrMaterialsPlugin } from "../lib/carPbrMaterials";
import { createTextureCompressionPlugin } from "../lib/textureCompression";
import { createContactShadowsPlugin } from "../lib/contactShadows";
import { createBallAndGrassPbrPlugin } from "../lib/ballAndGrassPbr";
import { createFlickCameraStabilizerPlugin } from "../lib/flickCameraStabilizer";
import { createPostProcessingPlugin } from "../lib/postProcessing";
import {
  createReplayAudioPlugin,
  type ReplayAudioPlugin,
} from "../lib/replayAudio";
import {
  createAnalysisOverlayPlugin,
  type AnalysisOverlayPlugin,
} from "../lib/analysisOverlay";
import {
  asSubtrActorPlayer,
  BinaryReplayAdapter,
  enableBinaryAdapterSampling,
} from "../lib/binaryMotion";
import type {
  RenderQuality,
  AdvancedRenderSettings,
  ReplayListItem,
  ReplayLoadState,
  ReplaySession,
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

const EMPTY_LOAD_STATE: ReplayLoadState = {
  status: "idle",
  progress: null,
  error: null,
};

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
  // Serializes the create-or-replace-replay section below. Without this, two
  // rapid replay selections (e.g. a cached one picked right after a slow
  // one) can run `replaceReplay`/`new ReplayPlayer` concurrently on the same
  // player/viewport with no guaranteed completion order — whichever finishes
  // last silently wins, even if the user picked it first. Combined with the
  // generation check inside, only the truly latest selection ever applies.
  const playerMutationRef = useRef<Promise<unknown>>(Promise.resolve());
  const generationRef = useRef(0);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const performanceControllerRef =
    useRef<PlayerPerformanceController | null>(null);
  const preloadPromisesRef = useRef(new Map<string, Promise<void>>());
  const [preloadStates, setPreloadStates] = useState<
    Record<string, "preloading" | "ready" | "error">
  >({});

  const disposePlayer = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    performanceControllerRef.current?.dispose();
    performanceControllerRef.current = null;
    playerRef.current?.destroy();
    playerRef.current = null;
    const viewport = viewportRef.current;
    if (viewport) {
      viewport.replaceChildren();
      delete viewport.dataset.motionFormat;
      delete viewport.dataset.motionBytes;
      delete viewport.dataset.motionSamples;
      delete viewport.dataset.motionSourceBytes;
      delete viewport.dataset.cameraLookSamples;
    }
  }, [viewportRef]);

  const clear = useCallback(() => {
    generationRef.current += 1;
    disposePlayer();
    setSession(null);
    setLoadState(EMPTY_LOAD_STATE);
  }, [disposePlayer]);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      disposePlayer();
    };
  }, [disposePlayer]);

  useEffect(() => {
    performanceControllerRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    performanceControllerRef.current?.setAdvancedSettings(advancedSettings);
  }, [advancedSettings]);

  const preloadReplay = useCallback(async (item: ReplayListItem) => {
    const existing = preloadPromisesRef.current.get(item.id);
    if (existing) return existing;

    const preload = (async () => {
      const cacheKey = replayCacheKey(item.id);
      if (await hasCachedReplay(cacheKey)) {
        setPreloadStates((current) => ({ ...current, [item.id]: "ready" }));
        return;
      }
      setPreloadStates((current) => ({
        ...current,
        [item.id]: "preloading",
      }));
      await new Promise<void>((resolve) => {
        if ("requestIdleCallback" in window) {
          window.requestIdleCallback(() => resolve(), { timeout: 2500 });
        } else {
          globalThis.setTimeout(resolve, 800);
        }
      });
      const file = await getReplayFile(item);
      assertReplayFile(file);
      const serialized = await parseReplayBuffersInWorker(
        new Uint8Array(await file.arrayBuffer()),
        { reportEveryNFrames: 800 },
      );
      await setCachedReplayBuffers(cacheKey, serialized);
      setPreloadStates((current) => ({ ...current, [item.id]: "ready" }));
    })().catch(() => {
      setPreloadStates((current) => ({ ...current, [item.id]: "error" }));
    });

    preloadPromisesRef.current.set(item.id, preload);
    await preload;
  }, []);

  const loadReplay = useCallback(
    async (item: ReplayListItem) => {
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      if (!playerRef.current) setSession(null);
      setLoadState({ status: "reading", progress: null, error: null });

      try {
        const cacheKey = replayCacheKey(item.id);
        const enginePromise = import("@rlrml/player");
        const pendingPreload = preloadPromisesRef.current.get(item.id);
        if (pendingPreload) await pendingPreload;
        const cachedReplayPromise = getCachedReplayBuffers(cacheKey);
        const file = await getReplayFile(item);
        assertReplayFile(file);
        if (generation !== generationRef.current) return;

        setLoadState({ status: "loading-engine", progress: null, error: null });
        const [engine, cachedReplay] = await Promise.all([
          enginePromise,
          cachedReplayPromise,
        ]);
        if (generation !== generationRef.current) return;

        let latestProgress: ReplayLoadProgress | null = null;
        let serialized = cachedReplay;
        if (!serialized) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          setLoadState({ status: "parsing", progress: null, error: null });
          const onProgress = (progress: ReplayLoadProgress) => {
            latestProgress = progress;
            if (generation === generationRef.current) {
              setLoadState({ status: "parsing", progress, error: null });
            }
          };
          serialized = await parseReplayBuffersInWorker(bytes, {
            reportEveryNFrames: 400,
            onProgress,
          });
          scheduleReplayCacheWrite(cacheKey, serialized);
        }
        if (generation !== generationRef.current) return;
        const parsed = deserializeReplay(serialized);

        const viewport = viewportRef.current;
        if (!viewport) throw new Error("No se pudo crear el visor 3D.");
        setLoadState({ status: "mounting", progress: latestProgress, error: null });

        const adapter = new BinaryReplayAdapter(
          parsed.motionDescriptor,
          parsed.motionBuffer,
        );
        const analysis = adapter.buildAnalysisDataset(4000);
        const replayAnalysisMeta = parsed.replay as typeof parsed.replay & {
          analysisLiveIntervals?: typeof analysis.liveIntervals;
          analysisLiveDuration?: number;
        };
        analysis.liveIntervals = replayAnalysisMeta.analysisLiveIntervals;
        analysis.liveDuration = replayAnalysisMeta.analysisLiveDuration;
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
        viewport.dataset.motionFormat = "float32";
        viewport.dataset.motionBytes = String(parsed.motionBuffer.byteLength);
        viewport.dataset.motionSourceBytes = String(
          parsed.motionDescriptor.sourceFrameJsonBytes,
        );
        viewport.dataset.motionSamples = String(
          parsed.motionDescriptor.ball.count +
            parsed.motionDescriptor.players.reduce(
              (total, player) => total + player.motion.count,
              0,
            ),
        );
        viewport.dataset.cameraLookSamples = String(
          parsed.motionDescriptor.players.reduce(
            (total, player) => total + player.look.count,
            0,
          ),
        );
        let player: ReplayPlayer | null = null;
        let createdPlayer = false;
        let skipped = false;
        const previousMutation = playerMutationRef.current;
        const mutation = previousMutation.catch(() => {}).then(async () => {
          // A newer selection may have already superseded this one while it
          // sat behind `previousMutation` — never touch the shared player.
          if (generation !== generationRef.current) {
            skipped = true;
            return;
          }
          player = playerRef.current;
          createdPlayer = !player;
          if (player) {
            await player.replaceReplay(asSubtrActorPlayer(adapter), parsed.replay, {
              currentTime: 0,
              preservePlayback: false,
            });
            enableBinaryAdapterSampling(player);
            (
              player
                .getPlugins()
                .find(
                  (plugin) => plugin.id === "analysis-overlay",
                ) as AnalysisOverlayPlugin | undefined
            )?.setDataset(analysis);
            (
              player
                .getPlugins()
                .find(
                  (plugin) => plugin.id === "replay-audio",
                ) as ReplayAudioPlugin | undefined
            )?.setReplayData(parsed.replay, tactical.contacts);
          } else {
            player = new engine.ReplayPlayer(
              viewport,
              asSubtrActorPlayer(adapter),
              {
              assetBase: import.meta.env.BASE_URL,
              autoplay: false,
              loop: false,
              effects: false,
              environment: false,
              motionInterpolation: "linear",
              motionSmoothing: false,
              initialSkipPostGoalTransitionsEnabled: true,
              plugins: [
                engine.createCameraPlugin(),
                createTextureCompressionPlugin(),
                createRecordedCameraLookPlugin(),
                // Stabilize the final recorded look, not the stock pose before
                // replay yaw/pitch has been applied.
                createFlickCameraStabilizerPlugin(),
                createCameraCollisionPlugin(),
                createLightweightBoostPadsPlugin(),
                createReplayAudioPlugin(parsed.replay, tactical.contacts),
                createAdaptivePlayerOverlayPlugin(),
                createAutomaticLodPlugin(),
                createCulledBoostTrailsPlugin(),
                createRocketLeagueFieldPlugin(),
                createStadiumLodPlugin(),
                createStadiumAppearancePlugin(),
                createBakedLightingPlugin(),
                createCarPbrMaterialsPlugin(),
                createBallAndGrassPbrPlugin(),
                createMaterialLodPlugin(),
                createContactShadowsPlugin(),
                createNearbyShadowsPlugin(),
                createAnalysisOverlayPlugin(analysis),
                createPostProcessingPlugin(),
                engine.createScoredTextPlugin(),
              ],
              },
              parsed.replay,
            );
            enableBinaryAdapterSampling(player);
            performanceControllerRef.current = installPlayerPerformanceController(
              player,
              viewport,
              quality,
              advancedSettings,
            );
            playerRef.current = player;
            await player.ready;
          }
        });
        playerMutationRef.current = mutation;
        await mutation;
        if (skipped || !player) return;
        const readyPlayer: ReplayPlayer = player;
        performanceControllerRef.current?.invalidate();
        if (generation !== generationRef.current) {
          if (createdPlayer) readyPlayer.destroy();
          return;
        }

        let lastPublishedAt = 0;
        let lastPlaying = false;
        let lastFrame = -1;
        let lastCameraSignature = "";
        const metadata = getReplayMetadata(parsed.motionDescriptor.rawMeta, item);
        const publish = (snapshot: PlayerSnapshot) => {
          setSession({
            player: readyPlayer,
            replay: parsed.replay,
            metadata,
            snapshot,
            analysis,
            tactical,
            report,
            rotations,
          });
        };
        unsubscribeRef.current = readyPlayer.subscribe((snapshot: PlayerSnapshot) => {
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

        publish(readyPlayer.getSnapshot() ?? initialSnapshot(parsed.replay));
        setLoadState({ status: "ready", progress: null, error: null });
      } catch (error) {
        if (generation !== generationRef.current) return;
        disposePlayer();
        const message =
          error instanceof Error ? error.message : "No se pudo abrir el replay.";
        setLoadState({ status: "error", progress: null, error: message });
      }
    },
    [advancedSettings, disposePlayer, quality, viewportRef],
  );

  return {
    loadState,
    session,
    player: playerRef,
    loadReplay,
    clear,
    preloadReplay,
    preloadStates,
  };
}
