/// <reference lib="webworker" />

import init, {
  get_replay_frames_data_json_with_progress,
  validate_replay,
} from "@rlrml/subtr-actor";
import {
  normalizeReplayDataAsync,
  SubtrActorPlayer,
  type RawReplayFramesData,
} from "@rlrml/player";
import { deriveReplayStats } from "../lib/replayStats";
import {
  BinaryReplayAdapter,
  packBinaryMotion,
} from "../lib/binaryMotion";
import { analyzeReplayTactics } from "../lib/tacticalAnalysis";
import { buildPostMatchReport } from "../lib/postMatchReport";
import {
  nativeContactMarkers,
  resolveReplayContacts,
} from "../lib/contactAnalysis";
import { analyzeRotations } from "../lib/rotationAnalysis";
import { computeBoostEfficiency } from "../lib/playerInsights";
import { attachLivePlay } from "../lib/livePlay";
import { analyzeCoaching } from "../lib/coachingAnalysis";
import { analyzeCompetitiveReplay } from "../lib/competitiveAnalysis";

type LoadMessage = {
  type: "load";
  bytes: ArrayBuffer;
  reportEveryNFrames: number;
};

const bindingsReady = init();
const workerScope = self as DedicatedWorkerGlobalScope;

workerScope.onmessage = async (event: MessageEvent<LoadMessage>) => {
  if (event.data.type !== "load") return;
  try {
    await bindingsReady;
    const bytes = new Uint8Array(event.data.bytes);
    workerScope.postMessage({
      type: "progress",
      progress: { stage: "validating", progress: 0 },
    });
    const validationResult = validate_replay(bytes) as
      | Map<string, unknown>
      | {
          valid: boolean;
          error?: string;
        };
    const validation = (validationResult instanceof Map
      ? Object.fromEntries(validationResult)
      : validationResult) as {
      valid: boolean;
      error?: string;
    };
    if (!validation.valid) {
      throw new Error(validation.error ?? "Replay validation failed");
    }
    const rawBytes = get_replay_frames_data_json_with_progress(
      bytes,
      (progress: unknown) => {
        workerScope.postMessage({ type: "progress", progress });
      },
      event.data.reportEveryNFrames,
    );
    workerScope.postMessage({
      type: "progress",
      progress: { stage: "normalizing", progress: 0 },
    });
    const raw = JSON.parse(
      new TextDecoder().decode(rawBytes),
    ) as RawReplayFramesData;
    const binaryMotion = packBinaryMotion(
      new SubtrActorPlayer(raw, {
        motionSmoothing: false,
      }),
      raw.meta,
      rawBytes.byteLength,
      raw,
    );
    const normalizedReplay = await normalizeReplayDataAsync(raw, {
      motionSmoothing: true,
      yieldEveryMs: 25,
      onProgress(progress, details) {
        workerScope.postMessage({
          type: "progress",
          progress: {
            stage: "normalizing",
            progress,
            processedFrames: details.processedFrames,
            totalFrames: details.totalFrames,
          },
        });
      },
    });
    const analysisDataset = new BinaryReplayAdapter(
      binaryMotion.descriptor,
      binaryMotion.buffer,
    ).buildAnalysisDataset(4000);
    attachLivePlay(analysisDataset, normalizedReplay);
    const contacts = resolveReplayContacts(
      analysisDataset,
      nativeContactMarkers(raw, binaryMotion.descriptor.rawStartTime),
    );
    const tacticalAnalysis = analyzeReplayTactics(analysisDataset, contacts);
    const competitiveAnalysis = analyzeCompetitiveReplay(
      analysisDataset,
      tacticalAnalysis,
      normalizedReplay,
    );
    const rotationAnalysis = analyzeRotations(
      analysisDataset,
      tacticalAnalysis.attackDirection,
      tacticalAnalysis,
    );
    const coachingAnalysis = analyzeCoaching(
      analysisDataset,
      tacticalAnalysis,
      rotationAnalysis,
      normalizedReplay.timelineEvents,
    );
    const analysisStats = deriveReplayStats(normalizedReplay, raw.meta);
    const postMatchReport = buildPostMatchReport(
      tacticalAnalysis,
      analysisDataset,
      analysisStats,
      normalizedReplay.timelineEvents,
      rotationAnalysis,
      normalizedReplay.boostPads,
      competitiveAnalysis.shotDanger,
    );
    // `replay.boostPads` is stripped below (see comment) before the client
    // ever sees it, so anything the UI needs from pad pickups has to be
    // precomputed here, same as `analysisStats`/`postMatchReport`.
    const boostEfficiency = computeBoostEfficiency(
      normalizedReplay.boostPads,
      analysisDataset,
      tacticalAnalysis,
    );
    const tacticalTimelineEvents = tacticalAnalysis.events.map((event) => ({
      id: event.id,
      time: event.time,
      seekTime: Math.max(0, event.time - 1.5),
      kind: event.kind,
      label: event.label,
      shortLabel: {
        turnover: "TO",
        pass: "PA",
        challenge: "50",
        center: "CE",
        double_commit: "DC",
      }[event.kind],
      playerId: event.playerId,
      playerName: event.playerName,
      secondaryPlayerId: event.secondaryPlayerId,
      secondaryPlayerName: event.secondaryPlayerName,
      isTeamZero: event.team === 0,
    }));
    // The renderer builds its motion adapter from `raw`. Keep only the
    // normalized metadata/timeline surface consumed by our HUD and player
    // controls instead of transferring a second full copy of every transform.
    const replay = {
      ...normalizedReplay,
      analysisStats,
      tacticalAnalysis,
      competitiveAnalysis,
      postMatchReport,
      rotationAnalysis,
      coachingAnalysis,
      boostEfficiency,
      analysisLiveIntervals: analysisDataset.liveIntervals,
      analysisLiveDuration: analysisDataset.liveDuration,
      timelineEvents: [
        ...normalizedReplay.timelineEvents,
        ...tacticalTimelineEvents,
      ].sort((left, right) => left.time - right.time),
      ballFrames: [],
      boostPads: [],
      players: normalizedReplay.players.map((player) => ({
        ...player,
        frames: [],
      })),
    };
    // `replay` and the motion descriptor are plain JSON-safe data (no
    // functions, no huge per-frame arrays — those were stripped above), so
    // structured clone carries them to the main thread with no encode/decode
    // step. JSON is only needed later, lazily, when persisting to IndexedDB
    // (see `serializeReplayForCache` in parseReplay.ts).
    workerScope.postMessage(
      {
        type: "done",
        replay,
        motionBuffer: binaryMotion.buffer,
        motionDescriptor: binaryMotion.descriptor,
        analysisDataset,
      },
      [
        binaryMotion.buffer,
        analysisDataset.ball.buffer,
        ...analysisDataset.players.map((player) => player.samples.buffer),
      ],
    );
  } catch (error) {
    workerScope.postMessage({
      type: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
