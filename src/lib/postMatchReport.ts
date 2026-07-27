import type { ReplayAnalysisDataset } from "./binaryMotion";
import type { PlayerReplayStats } from "./replayStats";
import type {
  TacticalAnalysis,
  TacticalEvent,
  TacticalEventKind,
} from "./tacticalAnalysis";
import {
  EMPTY_ROTATION_ANALYSIS,
  type RotationAnalysis,
} from "./rotationAnalysis";

export type ReportSignalTone = "positive" | "warning" | "neutral";

export interface ReportSignal {
  label: string;
  detail: string;
  tone: ReportSignalTone;
  time?: number;
}

export interface PlayerPostMatchReport {
  playerId: string;
  playerName: string;
  team: 0 | 1;
  rating: number;
  averageSpeedKph: number;
  lowBoostPercent: number;
  strengths: ReportSignal[];
  errors: ReportSignal[];
  recommendations: string[];
}

export interface PostMatchMoment {
  id: string;
  time: number;
  team: 0 | 1 | null;
  label: string;
  detail: string;
  tone: ReportSignalTone;
}

export interface PostMatchReport {
  version: 1;
  headline: string;
  summary: string;
  confidence: number;
  strengths: ReportSignal[];
  errors: ReportSignal[];
  moments: PostMatchMoment[];
  players: PlayerPostMatchReport[];
}

export const EMPTY_POST_MATCH_REPORT: PostMatchReport = {
  version: 1,
  headline: "Informe no disponible",
  summary: "No hay suficientes datos para generar conclusiones.",
  confidence: 0,
  strengths: [],
  errors: [],
  moments: [],
  players: [],
};

interface MatchEvent {
  id?: string;
  time: number;
  kind: string;
  playerId?: string | null;
  playerName?: string | null;
  isTeamZero?: boolean | null;
}

function countEvents(
  events: TacticalEvent[],
  playerId: string,
  kind: TacticalEventKind,
  includeSecondary = false,
): number {
  let total = 0;
  for (const event of events) {
    if (
      event.kind === kind &&
      (event.playerId === playerId ||
        (includeSecondary && event.secondaryPlayerId === playerId))
    ) {
      total += 1;
    }
  }
  return total;
}

function firstEvent(
  events: TacticalEvent[],
  playerId: string,
  kind: TacticalEventKind,
  asSecondary = false,
): TacticalEvent | undefined {
  return events.find(
    (event) =>
      event.kind === kind &&
      (asSecondary
        ? event.secondaryPlayerId === playerId
        : event.playerId === playerId),
  );
}

function trackMetrics(
  dataset: ReplayAnalysisDataset,
  playerId: string,
): { averageSpeedKph: number; lowBoostPercent: number } {
  const track = dataset.players.find((candidate) => candidate.id === playerId);
  if (!track?.samples.length) {
    return { averageSpeedKph: 0, lowBoostPercent: 0 };
  }
  let speed = 0;
  let lowBoost = 0;
  let samples = 0;
  for (let base = 0; base < track.samples.length; base += track.stride) {
    speed += track.samples[base + 4] * 0.036;
    if (track.samples[base + 5] < 20) lowBoost += 1;
    samples += 1;
  }
  return {
    averageSpeedKph: samples ? speed / samples : 0,
    lowBoostPercent: samples ? (lowBoost / samples) * 100 : 0,
  };
}

function playerReport(
  stats: PlayerReplayStats,
  tactical: TacticalAnalysis,
  dataset: ReplayAnalysisDataset,
  rotations: RotationAnalysis,
): PlayerPostMatchReport {
  const team: 0 | 1 = stats.isTeamZero ? 0 : 1;
  const recoveries = countEvents(tactical.events, stats.id, "turnover");
  const passes = countEvents(tactical.events, stats.id, "pass");
  const challenges = countEvents(tactical.events, stats.id, "challenge");
  const centers = countEvents(tactical.events, stats.id, "center");
  const doubleCommits = countEvents(
    tactical.events,
    stats.id,
    "double_commit",
    true,
  );
  const losses = tactical.events.filter(
    (event) =>
      event.kind === "turnover" && event.secondaryPlayerId === stats.id,
  ).length;
  const metrics = trackMetrics(dataset, stats.id);
  const strengths: ReportSignal[] = [];
  const errors: ReportSignal[] = [];

  if (stats.goals + stats.assists > 0) {
    strengths.push({
      label: "Offensive impact",
      detail: `${stats.goals} goal(s) and ${stats.assists} assist(s)`,
      tone: "positive",
    });
  }
  if (stats.saves > 0) {
    strengths.push({
      label: "Defensive coverage",
      detail: `${stats.saves} save(s) recorded`,
      tone: "positive",
    });
  }
  if (recoveries > 0) {
    strengths.push({
      label: "Recovery",
      detail: `${recoveries} possession change(s) won`,
      tone: "positive",
      time: firstEvent(tactical.events, stats.id, "turnover")?.time,
    });
  }
  if (passes + centers > 0) {
    strengths.push({
      label: "Build-up",
      detail: `${passes} pass(es) and ${centers} center(s) detected`,
      tone: "positive",
      time:
        firstEvent(tactical.events, stats.id, "center")?.time ??
        firstEvent(tactical.events, stats.id, "pass")?.time,
    });
  }
  if (challenges > 1) {
    strengths.push({
      label: "Challenge presence",
      detail: `${challenges} relevant challenges`,
      tone: "positive",
    });
  }
  if (doubleCommits > 0) {
    errors.push({
      label: "Double commit",
      detail: `${doubleCommits} overlap(s) with a teammate`,
      tone: "warning",
      time: firstEvent(tactical.events, stats.id, "double_commit")?.time,
    });
  }
  if (losses > 0) {
    errors.push({
      label: "Possession lost",
      detail: `${losses} loss(es) detected under pressure`,
      tone: "warning",
      time: firstEvent(tactical.events, stats.id, "turnover", true)?.time,
    });
  }
  if (metrics.lowBoostPercent > 42) {
    errors.push({
      label: "Boost economy",
      detail: `${metrics.lowBoostPercent.toFixed(0)}% of the time below 20`,
      tone: "warning",
    });
  }
  const rotationFindings = rotations.findings.filter((finding) =>
    finding.playerIds.includes(stats.id),
  );
  if (rotationFindings.length) {
    const first = rotationFindings[0];
    errors.push({
      label: first.label,
      detail: `${rotationFindings.length} rotation risk(s) detected`,
      tone: "warning",
      time: first.time,
    });
  }

  const recommendations: string[] = [];
  if (doubleCommits) {
    recommendations.push(
      "Stagger the rotation and confirm your teammate's exit before challenging.",
    );
  }
  if (losses) {
    recommendations.push(
      "Prioritize a safe touch or lateral exit when under immediate pressure.",
    );
  }
  if (metrics.lowBoostPercent > 42) {
    recommendations.push(
      "Work small pads into your route to sustain pressure without abandoning the play.",
    );
  }
  if (!passes && !centers && stats.shots > 0) {
    recommendations.push(
      "Look for a second passing option before a low-probability shot.",
    );
  }
  if (rotationFindings.some((finding) => finding.kind === "no_last_man")) {
    recommendations.push(
      "Keep a player behind the ball until offensive control is confirmed.",
    );
  }
  if (rotationFindings.some((finding) => finding.kind === "crowding")) {
    recommendations.push(
      "Open up the support lane and avoid joining the first player on the same ball.",
    );
  }
  if (!recommendations.length) {
    recommendations.push(
      "Review the highlighted plays and repeat the most stable positioning pattern.",
    );
  }

  const positiveScore =
    stats.goals * 7 +
    stats.assists * 5 +
    stats.saves * 4 +
    recoveries * 2 +
    centers * 2 +
    Math.min(4, challenges);
  const penalty = doubleCommits * 5 + losses * 3;
  return {
    playerId: stats.id,
    playerName: stats.name,
    team,
    rating: Math.max(35, Math.min(99, Math.round(62 + positiveScore - penalty))),
    averageSpeedKph: Math.round(metrics.averageSpeedKph),
    lowBoostPercent: Math.round(metrics.lowBoostPercent),
    strengths: strengths.slice(0, 3),
    errors: errors.slice(0, 3),
    recommendations: recommendations.slice(0, 3),
  };
}

export function buildPostMatchReport(
  tactical: TacticalAnalysis,
  dataset: ReplayAnalysisDataset,
  stats: PlayerReplayStats[],
  matchEvents: MatchEvent[],
  rotations: RotationAnalysis = EMPTY_ROTATION_ANALYSIS,
): PostMatchReport {
  const goals = matchEvents.filter((event) => event.kind === "goal");
  const score = goals.reduce(
    (result, goal) => {
      result[goal.isTeamZero === false ? 1 : 0] += 1;
      return result;
    },
    [0, 0],
  );
  const players = stats.map((player) =>
    playerReport(player, tactical, dataset, rotations),
  );
  const bluePossession = tactical.possession.bluePercent;
  const possessionLeader =
    Math.abs(bluePossession - 50) < 4
      ? null
      : bluePossession > 50
        ? 0
        : 1;
  const strengths: ReportSignal[] = [];
  const errors: ReportSignal[] = [];
  if (possessionLeader !== null) {
    strengths.push({
      label: `${possessionLeader === 0 ? "Blue" : "Orange"} control`,
      detail: `${Math.max(bluePossession, 100 - bluePossession).toFixed(0)}% estimated possession`,
      tone: "positive",
    });
  }
  const doubleCommits = tactical.events.filter(
    (event) => event.kind === "double_commit",
  );
  if (doubleCommits.length) {
    errors.push({
      label: "Collective coordination",
      detail: `${doubleCommits.length} double commit(s) detected`,
      tone: "warning",
      time: doubleCommits[0].time,
    });
  }
  if (rotations.findings.length) {
    errors.push({
      label: "Rotational structure",
      detail: `${rotations.findings.length} situation(s) to review`,
      tone: "warning",
      time: rotations.findings[0].time,
    });
  }
  const centers = tactical.events.filter((event) => event.kind === "center");
  if (centers.length) {
    strengths.push({
      label: "Wide-lane generation",
      detail: `${centers.length} center(s) with an entry into the central lane`,
      tone: "positive",
      time: centers[0].time,
    });
  }

  const moments: PostMatchMoment[] = goals.map((event, index) => ({
    id: event.id ?? `goal-${index}-${event.time}`,
    time: event.time,
    team: event.isTeamZero === false ? 1 : 0,
    label: "Goal",
    detail: event.playerName ?? "Team goal",
    tone: "positive",
  }));
  for (const event of tactical.events) {
    if (
      event.confidence < 0.72 ||
      !["turnover", "center", "double_commit"].includes(event.kind)
    ) {
      continue;
    }
    moments.push({
      id: event.id,
      time: event.time,
      team: event.team,
      label:
        event.kind === "turnover"
          ? "Change of possession"
          : event.kind === "center"
            ? "Attack"
            : "Rotation error",
      detail: event.label,
      tone: event.kind === "double_commit" ? "warning" : "neutral",
    });
  }
  moments.sort((left, right) => left.time - right.time);

  const winner =
    score[0] === score[1] ? null : score[0] > score[1] ? "blue" : "orange";
  return {
    version: 1,
    headline:
      winner === null
        ? `Even match · ${score[0]}–${score[1]}`
        : `${winner === "blue" ? "Blue" : "Orange"} win · ${score[0]}–${score[1]}`,
    summary:
      tactical.events.length > 0
        ? `${tactical.plays.length} complete plays and ${tactical.events.length} tactical actions analyzed locally.`
        : "This replay has few possession changes with sufficient confidence.",
    confidence: Math.min(
      0.95,
      0.55 + Math.min(0.35, tactical.events.length * 0.012),
    ),
    strengths,
    errors,
    moments: moments.slice(0, 12),
    players,
  };
}
