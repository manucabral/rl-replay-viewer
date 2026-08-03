import { ReplayPlayer, createCameraPlugin, createScoredTextPlugin } from "@rlrml/player";
import type { ReplayModel } from "@rlrml/player";
import {
  type AnalysisOverlayPlugin,
} from "./analysisOverlay";
import {
  asSubtrActorPlayer,
  BinaryReplayAdapter,
  enableBinaryAdapterSampling,
  type ReplayAnalysisDataset,
} from "./binaryMotion";
import type { ParsedReplayLoadResult } from "./parseReplay";
import {
  createReplayAudioPlugin,
  type ReplayAudioPlugin,
} from "./replayAudio";
import type { TacticalAnalysis } from "./tacticalAnalysis";

export interface PreparedRuntimeReplay {
  adapter: BinaryReplayAdapter;
  analysis: ReplayAnalysisDataset;
}

export function prepareRuntimeReplay(
  parsed: ParsedReplayLoadResult,
): PreparedRuntimeReplay {
  const adapter = new BinaryReplayAdapter(
    parsed.motionDescriptor,
    parsed.motionBuffer,
  );
  // The parser worker already built this dataset for tactical analysis.
  // Cached legacy records can still fall back to rebuilding it locally.
  const analysis =
    parsed.analysisDataset ?? adapter.buildAnalysisDataset(4000);
  const replayAnalysisMeta = parsed.replay as typeof parsed.replay & {
    analysisLiveIntervals?: typeof analysis.liveIntervals;
    analysisLiveDuration?: number;
  };
  analysis.liveIntervals = replayAnalysisMeta.analysisLiveIntervals;
  analysis.liveDuration = replayAnalysisMeta.analysisLiveDuration;
  return { adapter, analysis };
}

export async function replaceRuntimeReplay(
  player: ReplayPlayer,
  prepared: PreparedRuntimeReplay,
  replay: ReplayModel,
  tactical: TacticalAnalysis,
): Promise<void> {
  await player.replaceReplay(asSubtrActorPlayer(prepared.adapter), replay, {
    currentTime: 0,
    preservePlayback: false,
  });
  enableBinaryAdapterSampling(player);
  (
    player
      .getPlugins()
      .find((plugin) => plugin.id === "analysis-overlay") as
      | AnalysisOverlayPlugin
      | undefined
  )?.setDataset(prepared.analysis);
  (
    player.getPlugins().find((plugin) => plugin.id === "replay-audio") as
      | ReplayAudioPlugin
      | undefined
  )?.setReplayData(replay, tactical.contacts);
}

export function createRuntimePlayer(
  viewport: HTMLDivElement,
  prepared: PreparedRuntimeReplay,
  replay: ReplayModel,
  tactical: TacticalAnalysis,
): ReplayPlayer {
  const player = new ReplayPlayer(
    viewport,
    asSubtrActorPlayer(prepared.adapter),
    {
      assetBase: import.meta.env.BASE_URL,
      autoplay: false,
      loop: false,
      effects: true,
      environment: false,
      motionInterpolation: "linear",
      motionSmoothing: false,
      initialSkipPostGoalTransitionsEnabled: true,
      plugins: [
        createCameraPlugin(),
        createReplayAudioPlugin(replay, tactical.contacts),
        createScoredTextPlugin(),
      ],
    },
    replay,
  );
  enableBinaryAdapterSampling(player);
  return player;
}

export async function loadRuntimeEnhancer(): Promise<
  (
    player: ReplayPlayer,
    analysis: ReplayAnalysisDataset,
    shouldContinue?: () => boolean,
  ) => Promise<void>
> {
  const { installReplayVisualPlugins } = await import("./replayVisualPlugins");
  return installReplayVisualPlugins;
}
