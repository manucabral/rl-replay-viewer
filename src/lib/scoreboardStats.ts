import type { ReplayModel, ReplayTimelineEvent } from "@rlrml/player";
import type { TacticalAnalysis } from "./tacticalAnalysis";

type Metric =
  | "goals"
  | "assists"
  | "shots"
  | "saves"
  | "demos"
  | "touches"
  | "fiftiesWon"
  | "fiftiesNeutral"
  | "fiftiesLost";

type MetricTimes = Record<Metric, number[]>;

export interface ScoreboardPlayerIndex {
  id: string;
  name: string;
  team: 0 | 1;
  times: MetricTimes;
}

export interface ScoreboardIndex {
  players: ScoreboardPlayerIndex[];
}

export interface ScoreboardPlayerAtTime {
  id: string;
  name: string;
  team: 0 | 1;
  goals: number;
  assists: number;
  shots: number;
  saves: number;
  demos: number;
  touches: number;
  fiftiesWon: number;
  fiftiesNeutral: number;
  fiftiesLost: number;
  boost: number;
}

const EMPTY_TIMES = (): MetricTimes => ({
  goals: [],
  assists: [],
  shots: [],
  saves: [],
  demos: [],
  touches: [],
  fiftiesWon: [],
  fiftiesNeutral: [],
  fiftiesLost: [],
});

function normalizeName(value: string | null | undefined) {
  return value?.trim().toLocaleLowerCase() ?? "";
}

function eventMetric(event: ReplayTimelineEvent): Metric | null {
  if (event.kind === "goal") return "goals";
  if (event.kind === "assist") return "assists";
  if (event.kind === "shot") return "shots";
  if (event.kind === "save") return "saves";
  if (event.kind === "demo") return "demos";
  return null;
}

function upperBound(values: number[], time: number) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle] <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function buildScoreboardIndex(
  replay: ReplayModel,
  tactical: TacticalAnalysis,
): ScoreboardIndex {
  const players = replay.players.map<ScoreboardPlayerIndex>((player) => ({
    id: player.id,
    name: player.name,
    team: player.isTeamZero ? 0 : 1,
    times: EMPTY_TIMES(),
  }));
  const byId = new Map(players.map((player) => [player.id, player]));
  const byName = new Map(
    players.map((player) => [normalizeName(player.name), player]),
  );
  const resolve = (
    id: string | null | undefined,
    name: string | null | undefined,
  ) => (id ? byId.get(id) : undefined) ?? byName.get(normalizeName(name));

  for (const event of replay.timelineEvents) {
    const metric = eventMetric(event);
    if (!metric) continue;
    resolve(event.playerId, event.playerName)?.times[metric].push(event.time);
  }
  for (const contact of tactical.contacts) {
    resolve(contact.playerId, contact.playerName)?.times.touches.push(
      contact.time,
    );
  }
  for (const fifty of tactical.fifties) {
    const player = byId.get(fifty.playerId);
    if (!player) continue;
    player.times[
      fifty.result === "won"
        ? "fiftiesWon"
        : fifty.result === "lost"
          ? "fiftiesLost"
          : "fiftiesNeutral"
    ].push(fifty.time);
  }
  for (const player of players) {
    for (const values of Object.values(player.times)) {
      values.sort((left, right) => left - right);
    }
  }
  return { players };
}

export function scoreboardPlayersAtTime(
  index: ScoreboardIndex,
  time: number,
  boostByPlayer: ReadonlyMap<string, number> = new Map(),
): ScoreboardPlayerAtTime[] {
  return index.players.map((player) => ({
    id: player.id,
    name: player.name,
    team: player.team,
    goals: upperBound(player.times.goals, time),
    assists: upperBound(player.times.assists, time),
    shots: upperBound(player.times.shots, time),
    saves: upperBound(player.times.saves, time),
    demos: upperBound(player.times.demos, time),
    touches: upperBound(player.times.touches, time),
    fiftiesWon: upperBound(player.times.fiftiesWon, time),
    fiftiesNeutral: upperBound(player.times.fiftiesNeutral, time),
    fiftiesLost: upperBound(player.times.fiftiesLost, time),
    boost: Math.round(
      Math.max(0, Math.min(100, boostByPlayer.get(player.id) ?? 0)),
    ),
  }));
}
