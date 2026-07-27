import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";

export interface PlayInterval {
  start: number;
  end: number;
}

export interface IntervalMetrics {
  averageSpeedKph: number;
  boostUsed: number;
  distanceMeters: number;
  averagePosition: { x: number; y: number };
  samples: number;
}

export function intervalMetrics(
  track: ReplayAnalysisTrack,
  interval: PlayInterval,
): IntervalMetrics {
  const values = track.samples;
  const stride = track.stride;
  let speed = 0;
  let boostUsed = 0;
  let distance = 0;
  let positionX = 0;
  let positionY = 0;
  let samples = 0;
  let previousBase = -1;
  for (let base = 0; base < values.length; base += stride) {
    const time = values[base];
    if (time < interval.start) continue;
    if (time > interval.end) break;
    speed += values[base + 4];
    positionX += values[base + 1];
    positionY += values[base + 3];
    if (previousBase >= 0) {
      distance += Math.hypot(
        values[base + 1] - values[previousBase + 1],
        values[base + 2] - values[previousBase + 2],
        values[base + 3] - values[previousBase + 3],
      );
      boostUsed += Math.max(0, values[previousBase + 5] - values[base + 5]);
    }
    previousBase = base;
    samples += 1;
  }
  return {
    averageSpeedKph: samples ? (speed / samples) * 0.036 : 0,
    boostUsed,
    distanceMeters: distance / 100,
    averagePosition: {
      x: samples ? positionX / samples / 100 : 0,
      y: samples ? positionY / samples / 100 : 0,
    },
    samples,
  };
}

export function analysisTrack(
  dataset: ReplayAnalysisDataset,
  id: string,
): ReplayAnalysisTrack | null {
  return dataset.players.find((player) => player.id === id) ?? null;
}
