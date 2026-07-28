import type { ReplayModel } from "@rlrml/player";
import type { ReplayAnalysisDataset } from "./binaryMotion";

export interface LivePlayInterval {
  start: number;
  end: number;
}

function dominantActiveState(replay: ReplayModel): number | null {
  const counts = new Map<number, number>();
  for (const frame of replay.frames) {
    if (frame.kickoffCountdown > 0) continue;
    counts.set(frame.gameState, (counts.get(frame.gameState) ?? 0) + 1);
  }
  let state: number | null = null;
  let maximum = 0;
  for (const [candidate, count] of counts) {
    if (count > maximum) {
      state = candidate;
      maximum = count;
    }
  }
  return state;
}

/**
 * Rocket League records countdowns, goal celebrations and the post-match
 * state in the same motion stream as live play. The modal non-countdown game
 * state is the actual playing state across supported online replays.
 */
export function deriveLivePlayIntervals(
  replay: ReplayModel,
): LivePlayInterval[] {
  const activeState = dominantActiveState(replay);
  if (activeState === null || replay.frames.length === 0) {
    return replay.duration > 0 ? [{ start: 0, end: replay.duration }] : [];
  }
  const intervals: LivePlayInterval[] = [];
  let start: number | null = null;
  for (const frame of replay.frames) {
    const live =
      frame.gameState === activeState && frame.kickoffCountdown <= 0;
    if (live && start === null) start = frame.time;
    if (!live && start !== null) {
      if (frame.time > start) intervals.push({ start, end: frame.time });
      start = null;
    }
  }
  if (start !== null && replay.duration > start) {
    intervals.push({ start, end: replay.duration });
  }
  return intervals;
}

export function liveDuration(intervals: LivePlayInterval[]): number {
  return intervals.reduce(
    (total, interval) => total + Math.max(0, interval.end - interval.start),
    0,
  );
}

/**
 * Resolves the replay recorder among cars whose motion track spans the first
 * live kickoff. Replays without a PlayerName header fall back deterministically
 * to the first kickoff participant so Follow Player still has a valid target.
 */
export function chooseReplayOwnerPlayerId(
  dataset: ReplayAnalysisDataset,
  ownerPlayerName: string | null,
): string | null {
  const kickoffTime = dataset.liveIntervals?.[0]?.start ?? 0;
  const candidates = dataset.players.filter((track) => {
    if (!track.samples.length) return false;
    const firstTime = track.samples[0];
    const lastTime = track.samples[track.samples.length - track.stride];
    return firstTime <= kickoffTime + 1 && lastTime >= kickoffTime;
  });
  if (!candidates.length) return null;
  const normalizedOwner = ownerPlayerName?.trim().toLocaleLowerCase();
  const owner = normalizedOwner
    ? candidates.find(
        (track) => track.name.trim().toLocaleLowerCase() === normalizedOwner,
      )
    : null;
  return owner?.id ?? candidates[0].id;
}

export function isReplayTimeLive(
  dataset: Pick<ReplayAnalysisDataset, "liveIntervals">,
  time: number,
): boolean {
  const intervals = dataset.liveIntervals;
  if (!intervals?.length) return true;
  let low = 0;
  let high = intervals.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const interval = intervals[middle];
    if (time < interval.start) high = middle - 1;
    else if (time > interval.end) low = middle + 1;
    else return true;
  }
  return false;
}

export function attachLivePlay(
  dataset: ReplayAnalysisDataset,
  replay: ReplayModel,
): ReplayAnalysisDataset {
  const intervals = deriveLivePlayIntervals(replay);
  dataset.liveIntervals = intervals;
  dataset.liveDuration = liveDuration(intervals);
  return dataset;
}
