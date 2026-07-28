import type { ReplayAnalysisDataset, ReplayAnalysisTrack } from "./binaryMotion";
import type { TacticalAnalysis } from "./tacticalAnalysis";
import type { ReplayBoostPad } from "@rlrml/player";
import { isReplayTimeLive } from "./livePlay";

export const WASTED_PICKUP_BOOST_THRESHOLD = 80;

const SUPERSONIC_UU_S = 2200;
const FIELD_HALF_LENGTH = 5120;
const THIRD_BOUNDARY = FIELD_HALF_LENGTH / 3;

export interface PlayerInsight {
  playerId: string;
  distanceMeters: number;
  averageSpeedKph: number;
  supersonicPercent: number;
  groundPercent: number;
  defensiveThirdPercent: number;
  neutralThirdPercent: number;
  offensiveThirdPercent: number;
}

const EMPTY_INSIGHT: Omit<PlayerInsight, "playerId"> = {
  distanceMeters: 0,
  averageSpeedKph: 0,
  supersonicPercent: 0,
  groundPercent: 0,
  defensiveThirdPercent: 0,
  neutralThirdPercent: 0,
  offensiveThirdPercent: 0,
};

/**
 * Derives per-player positioning and movement insights from the packed
 * analysis dataset — no re-parsing, just a second pass over the same
 * downsampled samples used for the tactical map and heatmaps.
 */
export function computePlayerInsights(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
): Record<string, PlayerInsight> {
  const result: Record<string, PlayerInsight> = {};
  for (const track of dataset.players) {
    const direction =
      tactical.attackDirection[track.team === 1 ? "orange" : "blue"] ?? 1;
    const { samples, stride } = track;
    if (!samples.length) {
      result[track.id] = { playerId: track.id, ...EMPTY_INSIGHT };
      continue;
    }
    let distance = 0;
    let speedTotal = 0;
    let supersonicSamples = 0;
    let groundSamples = 0;
    let defensiveSamples = 0;
    let neutralSamples = 0;
    let offensiveSamples = 0;
    let sampleCount = 0;
    let previousBase = -1;
    for (let base = 0; base < samples.length; base += stride) {
      if (!isReplayTimeLive(dataset, samples[base])) {
        previousBase = -1;
        continue;
      }
      const z = samples[base + 3];
      const speed = samples[base + 4];
      speedTotal += speed;
      if (speed >= SUPERSONIC_UU_S) supersonicSamples += 1;
      if (samples[base + 2] < 40) groundSamples += 1;
      const attackZ = z * direction;
      if (attackZ < -THIRD_BOUNDARY) defensiveSamples += 1;
      else if (attackZ > THIRD_BOUNDARY) offensiveSamples += 1;
      else neutralSamples += 1;
      if (previousBase >= 0) {
        distance += Math.hypot(
          samples[base + 1] - samples[previousBase + 1],
          samples[base + 2] - samples[previousBase + 2],
          samples[base + 3] - samples[previousBase + 3],
        );
      }
      previousBase = base;
      sampleCount += 1;
    }
    result[track.id] = {
      playerId: track.id,
      distanceMeters: distance / 100,
      averageSpeedKph: sampleCount ? (speedTotal / sampleCount) * 0.036 : 0,
      supersonicPercent: sampleCount
        ? (supersonicSamples / sampleCount) * 100
        : 0,
      groundPercent: sampleCount ? (groundSamples / sampleCount) * 100 : 0,
      defensiveThirdPercent: sampleCount
        ? (defensiveSamples / sampleCount) * 100
        : 0,
      neutralThirdPercent: sampleCount
        ? (neutralSamples / sampleCount) * 100
        : 0,
      offensiveThirdPercent: sampleCount
        ? (offensiveSamples / sampleCount) * 100
        : 0,
    };
  }
  return result;
}

/** Downsamples a track's speed (km/h) or boost series to a fixed point
 * count for sparklines — the packed dataset already holds up to 1000
 * samples per track, far more than a tiny inline chart needs. */
export function sampleSeries(
  track: ReplayAnalysisTrack,
  field: "speed" | "boost",
  points = 40,
): number[] {
  const { samples, stride } = track;
  const count = samples.length / stride;
  if (count <= 0) return [];
  const fieldIndex = field === "speed" ? 4 : 5;
  const result: number[] = [];
  const step = Math.max(1, Math.floor(count / points));
  for (let index = 0; index < count; index += step) {
    const value = samples[index * stride + fieldIndex];
    result.push(field === "speed" ? value * 0.036 : value);
  }
  return result;
}

export interface BoostEfficiency {
  playerId: string;
  bigPadPickups: number;
  smallPadPickups: number;
  wastedPickups: number;
  nominalUnits: number;
  gainedUnits: number;
  wastedUnits: number;
  efficiencyPercent: number;
  wastedPercent: number;
}

export interface PlayerBoostProfile {
  playerId: string;
  averageBoost: number;
  zeroBoostPercent: number;
  lowBoostPercent: number;
  fullBoostPercent: number;
  rangePercents: [number, number, number, number];
}

export function computeBoostProfiles(
  dataset: ReplayAnalysisDataset,
): Record<string, PlayerBoostProfile> {
  const profiles: Record<string, PlayerBoostProfile> = {};
  for (const track of dataset.players) {
    let samples = 0;
    let boostTotal = 0;
    let zero = 0;
    let low = 0;
    let full = 0;
    const ranges = [0, 0, 0, 0];
    for (let base = 0; base < track.samples.length; base += track.stride) {
      const time = track.samples[base];
      if (!isReplayTimeLive(dataset, time)) continue;
      const boost = Math.max(0, Math.min(100, track.samples[base + 5]));
      boostTotal += boost;
      if (boost <= 1) zero += 1;
      if (boost < 25) low += 1;
      if (boost >= 99) full += 1;
      ranges[Math.min(3, Math.floor(boost / 25))] += 1;
      samples += 1;
    }
    profiles[track.id] = {
      playerId: track.id,
      averageBoost: samples ? boostTotal / samples : 0,
      zeroBoostPercent: samples ? (zero / samples) * 100 : 0,
      lowBoostPercent: samples ? (low / samples) * 100 : 0,
      fullBoostPercent: samples ? (full / samples) * 100 : 0,
      rangePercents: ranges.map((value) =>
        samples ? (value / samples) * 100 : 0,
      ) as [number, number, number, number],
    };
  }
  return profiles;
}

function boostAt(track: ReplayAnalysisTrack, time: number): number | null {
  const { samples, stride } = track;
  if (!samples.length) return null;
  let low = 0;
  let high = samples.length / stride - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (samples[middle * stride] <= time) low = middle;
    else high = middle - 1;
  }
  return samples[low * stride + 5];
}

/**
 * A "wasted" pickup is a pad grabbed while already sitting above the
 * threshold — the pad's boost is lost to the 100 cap instead of building a
 * reserve, and a rival could have used it instead.
 */
export function computeBoostEfficiency(
  boostPads: ReplayBoostPad[],
  dataset: ReplayAnalysisDataset,
): Record<string, BoostEfficiency> {
  const tracksById = new Map(
    dataset.players.map((track) => [track.id, track]),
  );
  const result = new Map<string, BoostEfficiency>();
  const entry = (id: string): BoostEfficiency => {
    let current = result.get(id);
    if (!current) {
      current = {
        playerId: id,
        bigPadPickups: 0,
        smallPadPickups: 0,
        wastedPickups: 0,
        nominalUnits: 0,
        gainedUnits: 0,
        wastedUnits: 0,
        efficiencyPercent: 100,
        wastedPercent: 0,
      };
      result.set(id, current);
    }
    return current;
  };
  for (const pad of boostPads) {
    for (const event of pad.events) {
      if (event.available || !event.playerId) continue;
      const playerEntry = entry(event.playerId);
      if (pad.size === "big") playerEntry.bigPadPickups += 1;
      else playerEntry.smallPadPickups += 1;
      const track = tracksById.get(event.playerId);
      const boostBefore = track ? boostAt(track, Math.max(0, event.time - 0.05)) : null;
      if (boostBefore !== null) {
        const nominal = pad.size === "big" ? 100 : 12;
        const gained =
          pad.size === "big"
            ? Math.max(0, 100 - boostBefore)
            : Math.max(0, Math.min(12, 100 - boostBefore));
        const wasted = Math.max(0, nominal - gained);
        playerEntry.nominalUnits += nominal;
        playerEntry.gainedUnits += gained;
        playerEntry.wastedUnits += wasted;
        if (wasted > 0.5) playerEntry.wastedPickups += 1;
      }
    }
  }
  const output: Record<string, BoostEfficiency> = {};
  for (const [id, value] of result) {
    value.efficiencyPercent = value.nominalUnits
      ? (value.gainedUnits / value.nominalUnits) * 100
      : 100;
    value.wastedPercent = value.nominalUnits
      ? (value.wastedUnits / value.nominalUnits) * 100
      : 0;
    output[id] = value;
  }
  return output;
}

type ReplayWithBoostEfficiency = {
  boostEfficiency?: Record<string, BoostEfficiency>;
  boostPads: ReplayBoostPad[];
};

/**
 * The worker strips `replay.boostPads` before it ever reaches the client (to
 * avoid shipping a second copy of pad pickup timelines already folded into
 * the binary motion buffer), so recomputing from `replay.boostPads` on the
 * client always sees an empty array. Read the value the worker precomputed
 * instead — same pattern as `deriveReplayStats`'s `analysisStats` cache.
 */
export function resolveBoostEfficiency(
  replay: ReplayWithBoostEfficiency,
  dataset: ReplayAnalysisDataset,
): Record<string, BoostEfficiency> {
  return replay.boostEfficiency ?? computeBoostEfficiency(replay.boostPads, dataset);
}
