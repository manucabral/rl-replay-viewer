import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";
import { isReplayTimeLive } from "./livePlay";
import type { TacticalAnalysis } from "./tacticalAnalysis";

export interface NextGoalProbability {
  time: number;
  blueGoal: number;
  orangeGoal: number;
  neutral: number;
}

interface StateSample {
  x: number;
  y: number;
  z: number;
  speed: number;
  boost: number;
}

const FIELD_HALF_LENGTH = 5120;
const MAX_CAR_SPEED = 2300;

function sigmoid(value: number): number {
  if (value >= 0) {
    const exponential = Math.exp(-value);
    return 1 / (1 + exponential);
  }
  const exponential = Math.exp(value);
  return exponential / (1 + exponential);
}

function baseAt(values: Float32Array, stride: number, time: number): number {
  let low = 0;
  let high = Math.max(0, values.length / stride - 1);
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (values[middle * stride] <= time) low = middle;
    else high = middle - 1;
  }
  return low * stride;
}

function playerAt(track: ReplayAnalysisTrack, time: number): StateSample {
  const base = baseAt(track.samples, track.stride, time);
  return {
    x: track.samples[base + 1] || 0,
    y: track.samples[base + 2] || 0,
    z: track.samples[base + 3] || 0,
    speed: track.samples[base + 4] || 0,
    boost: track.samples[base + 5] || 0,
  };
}

function ballAt(dataset: ReplayAnalysisDataset, time: number): StateSample {
  const base = baseAt(dataset.ball, dataset.ballStride, time);
  return {
    x: dataset.ball[base + 1] || 0,
    y: dataset.ball[base + 2] || 0,
    z: dataset.ball[base + 3] || 0,
    speed: dataset.ball[base + 4] || 0,
    boost: 0,
  };
}

function possessionAt(tactical: TacticalAnalysis, time: number): 0 | 1 | null {
  const segment = tactical.possessionSegments.find(
    (candidate) => time >= candidate.start && time <= candidate.end,
  );
  return segment?.team ?? null;
}

function evaluateState(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  time: number,
): NextGoalProbability {
  const ball = ballAt(dataset, time);
  const previousBall = ballAt(dataset, Math.max(0, time - 0.2));
  const blueDirection = tactical.attackDirection.blue;
  const ballProgress = (ball.z * blueDirection) / FIELD_HALF_LENGTH;
  const ballVelocity =
    ((ball.z - previousBall.z) / Math.max(0.05, time - Math.max(0, time - 0.2))) /
    MAX_CAR_SPEED;
  const possession = possessionAt(tactical, time);
  const team = ([0, 1] as const).map((teamId) => {
    let closestBall = Number.POSITIVE_INFINITY;
    let boost = 0;
    let goalSide = 0;
    let players = 0;
    const attackDirection =
      teamId === 0
        ? tactical.attackDirection.blue
        : tactical.attackDirection.orange;
    for (const track of dataset.players) {
      if (track.team !== teamId) continue;
      const sample = playerAt(track, time);
      closestBall = Math.min(
        closestBall,
        Math.hypot(sample.x - ball.x, sample.y - ball.y, sample.z - ball.z),
      );
      boost += Math.max(0, Math.min(100, sample.boost));
      if (sample.z * attackDirection < ball.z * attackDirection) goalSide += 1;
      players += 1;
    }
    return {
      closestBall: Number.isFinite(closestBall) ? closestBall : 5000,
      averageBoost: players ? boost / players : 0,
      coverage: players ? goalSide / players : 0,
    };
  });

  // This compact state-value baseline is intentionally data-only and
  // versionable. It supplies a stable 10-second probability surface now and
  // can later be replaced by trained coefficients without changing callers.
  const control =
    ballProgress * 1.35 +
    ballVelocity * blueDirection * 0.7 +
    (possession === 0 ? 0.75 : possession === 1 ? -0.75 : 0) +
    ((team[1].closestBall - team[0].closestBall) / 1800) * 0.65 +
    ((team[0].averageBoost - team[1].averageBoost) / 100) * 0.3 +
    (team[0].coverage - team[1].coverage) * 0.18;
  const proximityToEitherGoal = Math.abs(ball.z) / FIELD_HALF_LENGTH;
  const directSpeed = Math.min(1.5, Math.abs(ballVelocity));
  const controlledThreat = possession === null ? 0 : 0.35;
  const goalWithinTenSeconds = sigmoid(
    -2.25 + proximityToEitherGoal * 2.1 + directSpeed * 0.75 + controlledThreat,
  );
  const blueShare = sigmoid(control);
  const blueGoal = goalWithinTenSeconds * blueShare;
  const orangeGoal = goalWithinTenSeconds * (1 - blueShare);
  return {
    time,
    blueGoal,
    orangeGoal,
    neutral: Math.max(0, 1 - blueGoal - orangeGoal),
  };
}

export function computeNextGoalProbabilities(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  sampleInterval = 0.2,
): NextGoalProbability[] {
  const samples: NextGoalProbability[] = [];
  for (let time = 0; time <= dataset.duration; time += sampleInterval) {
    if (!isReplayTimeLive(dataset, time)) continue;
    samples.push(evaluateState(dataset, tactical, time));
  }
  return samples;
}

export function nextGoalProbabilityAt(
  samples: NextGoalProbability[],
  time: number,
): NextGoalProbability | null {
  if (!samples.length) return null;
  let low = 0;
  let high = samples.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (samples[middle].time <= time) low = middle;
    else high = middle - 1;
  }
  return samples[low];
}
