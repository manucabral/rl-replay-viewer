import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReplayModel } from "@rlrml/player";
import type { ReplayAnalysisDataset } from "../src/lib/binaryMotion";
import { attachLivePlay } from "../src/lib/livePlay";
import {
  nativeContactMarkers,
  resolveReplayContacts,
} from "../src/lib/contactAnalysis";
import { EMPTY_TACTICAL_ANALYSIS } from "../src/lib/tacticalAnalysis";
import { analyzeShotDanger } from "../src/lib/competitiveAnalysis";
import {
  fitXgModel,
  type XgTrainingExample,
} from "../src/lib/xgTraining";

const DEFAULT_REPLAY_DIRECTORY =
  "C:\\Users\\nania\\OneDrive\\Documentos\\My Games\\Rocket League\\TAGame\\DemosEpic";

function installFileFetch() {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url =
      input instanceof URL
        ? input
        : new URL(typeof input === "string" ? input : input.url);
    if (url.protocol === "file:") {
      return new Response(await readFile(fileURLToPath(url)), {
        headers: { "content-type": "application/wasm" },
      });
    }
    return nativeFetch(input, init);
  };
}

function replayDataset(replay: ReplayModel): ReplayAnalysisDataset {
  const ball: number[] = [];
  const step = Math.max(1, Math.ceil(replay.frames.length / 4000));
  for (let index = 0; index < replay.frames.length; index += step) {
    const state = replay.ballFrames[index];
    if (!state?.position) continue;
    const velocity = state.linearVelocity;
    ball.push(
      replay.frames[index].time,
      state.position.x,
      state.position.z,
      state.position.y,
      velocity ? Math.hypot(velocity.x, velocity.y, velocity.z) : 0,
    );
  }
  const players = replay.players.map((player) => {
    const samples: number[] = [];
    for (let index = 0; index < replay.frames.length; index += step) {
      const state = player.frames[index];
      if (!state?.position || state.isPresent === false) continue;
      const velocity = state.linearVelocity;
      const boost = Number.isFinite(state.boostFraction)
        ? state.boostFraction * 100
        : state.boostAmount;
      samples.push(
        replay.frames[index].time,
        state.position.x,
        state.position.z,
        state.position.y,
        velocity ? Math.hypot(velocity.x, velocity.y, velocity.z) : 0,
        boost,
        state.boostActive ? 1 : 0,
      );
    }
    return {
      id: player.id,
      name: player.name,
      team: player.isTeamZero ? 0 : 1,
      stride: 7 as const,
      samples: new Float32Array(samples),
    };
  });
  const dataset: ReplayAnalysisDataset = {
    duration: replay.duration,
    ball: new Float32Array(ball),
    ballStride: 5,
    players,
  };
  attachLivePlay(dataset, replay);
  return dataset;
}

async function main() {
  const directory =
    process.argv[2] ?? process.env.RL_REPLAY_DIR ?? DEFAULT_REPLAY_DIRECTORY;
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Replay directory does not exist: ${directory}`);
  }
  installFileFetch();
  const { loadReplayFromBytes } = await import("@rlrml/player");
  const availableNames = (await readdir(directory))
    .filter((name) => /\.replay$/i.test(name))
    .sort();
  const sizedNames = await Promise.all(
    availableNames.map(async (name) => ({
      name,
      size: (await stat(path.join(directory, name))).size,
    })),
  );
  const maximum = Number.parseInt(process.env.RL_XG_MAX_REPLAYS ?? "0", 10);
  const names = sizedNames
    .sort((left, right) => left.size - right.size)
    .slice(0, maximum > 0 ? maximum : undefined)
    .map((entry) => entry.name);
  const training: XgTrainingExample[] = [];
  const validation: XgTrainingExample[] = [];
  let failures = 0;
  for (const [index, name] of names.entries()) {
    try {
      const bytes = new Uint8Array(await readFile(path.join(directory, name)));
      const { replay, raw } = await loadReplayFromBytes(bytes, {
        useWorker: false,
        motionSmoothing: true,
      });
      const dataset = replayDataset(replay);
      const contacts = resolveReplayContacts(
        dataset,
        nativeContactMarkers(raw, replay.rawStartTime),
      );
      const initialAverage = (team: number) => {
        const tracks = dataset.players.filter((player) => player.team === team);
        return tracks.length
          ? tracks.reduce((sum, track) => sum + (track.samples[3] || 0), 0) /
              tracks.length
          : team === 0
            ? -1
            : 1;
      };
      const blueDirection: 1 | -1 = initialAverage(0) <= initialAverage(1) ? 1 : -1;
      const challengeEvents = contacts.flatMap((contact, contactIndex) => {
        const previous = contacts[contactIndex - 1];
        if (
          !previous ||
          previous.team === contact.team ||
          contact.time - previous.time > 0.8 ||
          !contact.playerId ||
          !contact.playerName
        ) {
          return [];
        }
        return [{
          id: `training-challenge-${contact.id}`,
          time: contact.time,
          kind: "challenge" as const,
          team: contact.team,
          playerId: contact.playerId,
          playerName: contact.playerName,
          secondaryPlayerId: previous.playerId ?? undefined,
          secondaryPlayerName: previous.playerName ?? undefined,
          label: "Challenge",
          confidence: Math.min(contact.confidence, previous.confidence),
          position: contact.position,
        }];
      });
      const tactical = {
        ...EMPTY_TACTICAL_ANALYSIS,
        contacts,
        events: challengeEvents,
        attackDirection: {
          blue: blueDirection,
          orange: (blueDirection * -1) as 1 | -1,
        },
      };
      const shots = analyzeShotDanger(dataset, tactical, replay.timelineEvents);
      const target = index % 5 === 0 ? validation : training;
      for (const shot of shots) {
        if (shot.result === "unknown") continue;
        target.push({ features: shot.features, goal: shot.result === "goal" });
      }
      console.log(
        `[${index + 1}/${names.length}] ${name}: ${shots.length} shots`,
      );
    } catch (error) {
      failures += 1;
      console.warn(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const model = fitXgModel(
    training,
    validation,
    `${names.length - failures} local replays; replay-level 80/20 split`,
  );
  const output = path.resolve("src/lib/models/xg-model.json");
  await writeFile(output, `${JSON.stringify(model, null, 2)}\n`, "utf8");
  console.log(
    `Trained ${model.sampleCount} shots (${model.positiveCount} goals); ` +
      `validation=${model.validation?.samples}, logloss=${model.validation?.logLoss.toFixed(4)}, ` +
      `brier=${model.validation?.brier.toFixed(4)} -> ${output}`,
  );
}

await main();
