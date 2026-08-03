import type { ReplayBoostPad } from "@rlrml/player";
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
import {
  computeBoostEfficiency,
  computeBoostProfiles,
  computePlayerInsights,
  type BoostEfficiency,
  type PlayerInsight,
} from "./playerInsights";
import { isReplayTimeLive } from "./livePlay";
import { teamExpectedGoals, type ShotDanger } from "./competitiveAnalysis";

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
  nativeScore: number;
  averageSpeedKph: number;
  lowBoostPercent: number;
  strengths: ReportSignal[];
  errors: ReportSignal[];
  recommendations: string[];
  metrics: PlayerReportMetrics;
}

export interface PlayerReportMetrics {
  contacts: number;
  dodgeContacts: number;
  controlledSeconds: number;
  challengesWon: number;
  fifties: number;
  fiftiesWon: number;
  fiftiesNeutral: number;
  fiftiesLost: number;
  passes: number;
  centers: number;
  averageSpeedKph: number;
  maxSpeedKph: number;
  averageShotSpeedKph: number;
  maxShotSpeedKph: number;
  aerialSeconds: number;
  groundSeconds: number;
  quickRecoveries: number;
  slowRecoveries: number;
  averageBallDistanceMeters: number;
  averageTeammateDistanceMeters: number;
  behindBallPercent: number;
  bigPadPickups: number;
  smallPadPickups: number;
  wastedBoost: number;
  averageBoost: number;
  defensiveThirdPercent: number;
  neutralThirdPercent: number;
  offensiveThirdPercent: number;
}

export interface TeamComparisonCategory {
  id:
    | "result"
    | "production"
    | "control"
    | "territory"
    | "challenges"
    | "rotation"
    | "boost";
  label: string;
  weight: number;
  blue: number;
  orange: number;
  winner: 0 | 1 | null;
  explanation: string;
}

export interface TeamComparison {
  verdict: "BLUE" | "ORANGE" | "EVEN" | "INSUFFICIENT EVIDENCE";
  blueScore: number;
  orangeScore: number;
  scoreDifference: number;
  activeSeconds: number;
  resolvedContacts: number;
  categories: TeamComparisonCategory[];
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
  version: 4;
  headline: string;
  summary: string;
  dataQuality: {
    nativePercent: number;
    exactContactPercent: number;
    contactResolutionPercent: number;
    highConfidenceContactPercent: number;
    controlCoveragePercent: number;
  };
  strengths: ReportSignal[];
  errors: ReportSignal[];
  moments: PostMatchMoment[];
  players: PlayerPostMatchReport[];
  teamComparison: TeamComparison;
}

export const EMPTY_POST_MATCH_REPORT: PostMatchReport = {
  version: 4,
  headline: "Informe no disponible",
  summary: "No hay suficientes datos para generar conclusiones.",
  dataQuality: {
    nativePercent: 0,
    exactContactPercent: 0,
    contactResolutionPercent: 0,
    highConfidenceContactPercent: 0,
    controlCoveragePercent: 0,
  },
  strengths: [],
  errors: [],
  moments: [],
  players: [],
  teamComparison: {
    verdict: "INSUFFICIENT EVIDENCE",
    blueScore: 0,
    orangeScore: 0,
    scoreDifference: 0,
    activeSeconds: 0,
    resolvedContacts: 0,
    categories: [],
  },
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
    if (!isReplayTimeLive(dataset, track.samples[base])) continue;
    speed += track.samples[base + 4] * 0.036;
    if (track.samples[base + 5] < 20) lowBoost += 1;
    samples += 1;
  }
  return {
    averageSpeedKph: samples ? speed / samples : 0,
    lowBoostPercent: samples ? (lowBoost / samples) * 100 : 0,
  };
}

function playerSpatialMetrics(
  playerId: string,
  team: 0 | 1,
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
) {
  const track = dataset.players.find((candidate) => candidate.id === playerId);
  if (!track) {
    return {
      averageBallDistanceMeters: 0,
      averageTeammateDistanceMeters: 0,
      behindBallPercent: 0,
      quickRecoveries: 0,
      slowRecoveries: 0,
    };
  }
  const teammates = dataset.players.filter(
    (candidate) => candidate.team === team && candidate.id !== playerId,
  );
  const baseAt = (samples: Float32Array, stride: number, time: number) => {
    let low = 0;
    let high = Math.max(0, samples.length / stride - 1);
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (samples[middle * stride] <= time) low = middle;
      else high = middle - 1;
    }
    return low * stride;
  };
  let ballDistance = 0;
  let teammateDistance = 0;
  let teammateSamples = 0;
  let behind = 0;
  let samples = 0;
  let airborneSince: number | null = null;
  let quickRecoveries = 0;
  let slowRecoveries = 0;
  const direction =
    tactical.attackDirection[team === 0 ? "blue" : "orange"] ?? 1;
  for (let base = 0; base < track.samples.length; base += track.stride) {
    const time = track.samples[base];
    if (!isReplayTimeLive(dataset, time)) continue;
    const ballBase = baseAt(dataset.ball, dataset.ballStride, time);
    const x = track.samples[base + 1];
    const y = track.samples[base + 2];
    const z = track.samples[base + 3];
    ballDistance += Math.hypot(
      x - dataset.ball[ballBase + 1],
      y - dataset.ball[ballBase + 2],
      z - dataset.ball[ballBase + 3],
    );
    if ((z - dataset.ball[ballBase + 3]) * direction <= 0) behind += 1;
    if (teammates.length) {
      let nearest = Number.POSITIVE_INFINITY;
      for (const teammate of teammates) {
        const teammateBase = baseAt(teammate.samples, teammate.stride, time);
        nearest = Math.min(
          nearest,
          Math.hypot(
            x - teammate.samples[teammateBase + 1],
            y - teammate.samples[teammateBase + 2],
            z - teammate.samples[teammateBase + 3],
          ),
        );
      }
      if (Number.isFinite(nearest)) {
        teammateDistance += nearest;
        teammateSamples += 1;
      }
    }
    if (y > 105 && airborneSince === null) airborneSince = time;
    if (y < 55 && airborneSince !== null) {
      const duration = time - airborneSince;
      if (duration <= 1.25) quickRecoveries += 1;
      else if (duration >= 2.25) slowRecoveries += 1;
      airborneSince = null;
    }
    samples += 1;
  }
  return {
    averageBallDistanceMeters: samples ? ballDistance / samples / 100 : 0,
    averageTeammateDistanceMeters: teammateSamples
      ? teammateDistance / teammateSamples / 100
      : 0,
    behindBallPercent: samples ? (behind / samples) * 100 : 0,
    quickRecoveries,
    slowRecoveries,
  };
}

function playerReport(
  stats: PlayerReplayStats,
  tactical: TacticalAnalysis,
  dataset: ReplayAnalysisDataset,
  insight: PlayerInsight | undefined,
  boostEfficiency: BoostEfficiency | undefined,
  averageBoost: number,
): PlayerPostMatchReport {
  const team: 0 | 1 = stats.isTeamZero ? 0 : 1;
  const recoveries = countEvents(tactical.events, stats.id, "turnover");
  const passes = countEvents(tactical.events, stats.id, "pass");
  const challenges = countEvents(tactical.events, stats.id, "challenge");
  const playerFifties = tactical.fifties.filter(
    (fifty) => fifty.playerId === stats.id,
  );
  const fiftiesWon = playerFifties.filter(
    (fifty) => fifty.result === "won",
  ).length;
  const centers = countEvents(tactical.events, stats.id, "center");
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
  if (playerFifties.length > 1) {
    strengths.push({
      label: "Fifties",
      detail: `${fiftiesWon}-${playerFifties.filter((fifty) => fifty.result === "neutral").length}-${playerFifties.filter((fifty) => fifty.result === "lost").length} W-N-L`,
      tone: "positive",
    });
  }
  const dangerousFifty = playerFifties.find(
    (fifty) => fifty.dangerConceded,
  );
  if (dangerousFifty) {
    errors.push({
      label: "Last-man fifty",
      detail: dangerousFifty.lastMan
        ? "Loss created immediate danger as last man"
        : "Loss sent the ball into the defensive third",
      tone: "warning",
      time: dangerousFifty.time,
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
  // Real matches skew defensive — players typically spend more time
  // shadowing/rotating in their own half than actually in the attacking
  // third, so the "high" and "low" bands here sit well under 33% (an even
  // three-way split), calibrated against observed replays rather than a
  // naive expectation.
  if (insight && insight.offensiveThirdPercent > 30) {
    strengths.push({
      label: "Attacking presence",
      detail: `${insight.offensiveThirdPercent.toFixed(0)}% of the match in the offensive third`,
      tone: "positive",
    });
  } else if (insight && insight.offensiveThirdPercent < 12 && stats.goals + stats.assists === 0) {
    errors.push({
      label: "Low offensive involvement",
      detail: `Only ${insight.offensiveThirdPercent.toFixed(0)}% of the match in the offensive third`,
      tone: "warning",
    });
  }
  if (
    boostEfficiency &&
    boostEfficiency.nominalUnits > 0 &&
    boostEfficiency.efficiencyPercent < 75
  ) {
    errors.push({
      label: "Boost pickup efficiency",
      detail: `${boostEfficiency.wastedUnits.toFixed(0)} potential boost units lost to the cap`,
      tone: "warning",
    });
  }

  const recommendations: string[] = [];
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
  if (
    boostEfficiency &&
    boostEfficiency.nominalUnits > 0 &&
    boostEfficiency.efficiencyPercent < 75
  ) {
    recommendations.push(
      "Skip pads you're already close to full on — leave them for a teammate running low.",
    );
  }
  if (!passes && !centers && stats.shots > 0) {
    recommendations.push(
      "Look for a second passing option before a low-probability shot.",
    );
  }
  if (dangerousFifty) {
    recommendations.push(
      dangerousFifty.lastMan
        ? "Neutralize or force wide instead of trying to win the last-man fifty."
        : "Delay the challenge until support can secure the follow-up.",
    );
  }
  const spatial = playerSpatialMetrics(stats.id, team, dataset, tactical);
  const contacts = tactical.contacts.filter(
    (contact) => contact.playerId === stats.id,
  );
  const controlledSeconds = tactical.possessionSegments
    .filter((segment) => segment.playerId === stats.id)
    .reduce((total, segment) => total + Math.max(0, segment.end - segment.start), 0);
  const liveSeconds =
    dataset.liveDuration ?? tactical.possession.liveSeconds ?? dataset.duration;

  return {
    playerId: stats.id,
    playerName: stats.name,
    team,
    nativeScore: stats.score,
    averageSpeedKph: Math.round(metrics.averageSpeedKph),
    lowBoostPercent: Math.round(metrics.lowBoostPercent),
    strengths: strengths.slice(0, 3),
    errors: errors.slice(0, 3),
    recommendations: recommendations.slice(0, 3),
    metrics: {
      contacts: contacts.length,
      dodgeContacts: contacts.filter((contact) => contact.dodgeContact).length,
      controlledSeconds,
      challengesWon: fiftiesWon || challenges,
      fifties: playerFifties.length,
      fiftiesWon,
      fiftiesNeutral: playerFifties.filter(
        (fifty) => fifty.result === "neutral",
      ).length,
      fiftiesLost: playerFifties.filter(
        (fifty) => fifty.result === "lost",
      ).length,
      passes,
      centers,
      averageSpeedKph: insight?.averageSpeedKph ?? metrics.averageSpeedKph,
      maxSpeedKph: stats.maxSpeedKph,
      averageShotSpeedKph: stats.averageShotSpeedKph,
      maxShotSpeedKph: stats.maxShotSpeedKph,
      aerialSeconds: liveSeconds * (1 - (insight?.groundPercent ?? 100) / 100),
      groundSeconds: liveSeconds * ((insight?.groundPercent ?? 100) / 100),
      quickRecoveries: spatial.quickRecoveries,
      slowRecoveries: spatial.slowRecoveries,
      averageBallDistanceMeters: spatial.averageBallDistanceMeters,
      averageTeammateDistanceMeters: spatial.averageTeammateDistanceMeters,
      behindBallPercent: spatial.behindBallPercent,
      bigPadPickups: boostEfficiency?.bigPadPickups ?? stats.bigBoostPickups,
      smallPadPickups:
        boostEfficiency?.smallPadPickups ??
        Math.max(0, stats.boostPickups - stats.bigBoostPickups),
      wastedBoost: boostEfficiency?.wastedUnits ?? 0,
      averageBoost,
      defensiveThirdPercent: insight?.defensiveThirdPercent ?? 0,
      neutralThirdPercent: insight?.neutralThirdPercent ?? 0,
      offensiveThirdPercent: insight?.offensiveThirdPercent ?? 0,
    },
  };
}

function comparisonCategory(
  id: TeamComparisonCategory["id"],
  label: string,
  weight: number,
  blue: number,
  orange: number,
  explanation: string,
): TeamComparisonCategory {
  const difference = blue - orange;
  return {
    id,
    label,
    weight,
    blue: Math.max(0, Math.min(100, blue)),
    orange: Math.max(0, Math.min(100, orange)),
    winner: Math.abs(difference) < 2 ? null : difference > 0 ? 0 : 1,
    explanation,
  };
}

function shareScores(blue: number, orange: number): [number, number] {
  const total = blue + orange;
  return total <= 0 ? [50, 50] : [(blue / total) * 100, (orange / total) * 100];
}

export function buildTeamComparison(
  tactical: TacticalAnalysis,
  stats: PlayerReplayStats[],
  score: [number, number],
  insights: Record<string, PlayerInsight>,
  boostEfficiency: Record<string, BoostEfficiency>,
): TeamComparison {
  const teamStats = ([0, 1] as const).map((team) =>
    stats.filter((player) => (player.isTeamZero ? 0 : 1) === team),
  );
  const productionRaw = teamStats.map((players) =>
    players.reduce(
      (total, player) =>
        total +
        player.goals * 5 +
        player.assists * 2 +
        player.shots +
        player.saves * 0.5,
      0,
    ),
  ) as [number, number];
  const production = shareScores(...productionRaw);
  const fiftySummary = tactical.fiftySummary ?? [
    {
      team: 0, total: 0, won: 0, neutral: 0, lost: 0,
      openPlayTotal: 0, openPlayWon: 0, kickoffTotal: 0,
      kickoffWon: 0, followUps: 0, dangerousLosses: 0, winPercent: 0,
    },
    {
      team: 1, total: 0, won: 0, neutral: 0, lost: 0,
      openPlayTotal: 0, openPlayWon: 0, kickoffTotal: 0,
      kickoffWon: 0, followUps: 0, dangerousLosses: 0, winPercent: 0,
    },
  ];
  const challengeRaw = fiftySummary.map(
    (summary) => summary.won + summary.neutral * 0.5,
  ) as [number, number];
  const challenges = shareScores(...challengeRaw);
  const territoryRaw = teamStats.map((players) => {
    if (!players.length) return 0;
    return (
      players.reduce(
        (total, player) =>
          total + (insights[player.id]?.offensiveThirdPercent ?? 0),
        0,
      ) / players.length
    );
  }) as [number, number];
  const territory = shareScores(...territoryRaw);
  const recoveryRaw = ([0, 1] as const).map(
    (team) =>
      tactical.events.filter(
        (event) =>
          event.kind === "turnover" &&
          event.team === team &&
          event.evidence !== "review_candidate",
      ).length,
  ) as [number, number];
  const recovery = shareScores(...recoveryRaw);
  const boostRaw = teamStats.map((players) => {
    if (!players.length) return 0;
    return (
      players.reduce(
        (total, player) =>
          total + (boostEfficiency[player.id]?.efficiencyPercent ?? 100),
        0,
      ) / players.length
    );
  }) as [number, number];
  const boost = shareScores(...boostRaw);
  const resultScores: [number, number] =
    score[0] === score[1] ? [50, 50] : score[0] > score[1] ? [100, 0] : [0, 100];
  const categories = [
    comparisonCategory("result", "Result", 30, ...resultScores, `${score[0]}–${score[1]} final score`),
    comparisonCategory("production", "Offensive production", 20, ...production, `${productionRaw[0].toFixed(1)} vs ${productionRaw[1].toFixed(1)} weighted output`),
    comparisonCategory("control", "Control", 15, tactical.possession.bluePercent, tactical.possession.orangePercent, `${tactical.possession.blueSeconds.toFixed(1)}s vs ${tactical.possession.orangeSeconds.toFixed(1)}s controlled`),
    comparisonCategory("territory", "Territory & pressure", 10, ...territory, `${territoryRaw[0].toFixed(0)}% vs ${territoryRaw[1].toFixed(0)}% average attacking-third occupation`),
    comparisonCategory("challenges", "Fifties", 10, ...challenges, `${fiftySummary[0].won}-${fiftySummary[0].neutral}-${fiftySummary[0].lost} vs ${fiftySummary[1].won}-${fiftySummary[1].neutral}-${fiftySummary[1].lost} W-N-L`),
    comparisonCategory("rotation", "Rotation & recoveries", 10, ...recovery, `${recoveryRaw[0]} vs ${recoveryRaw[1]} recoveries of possession`),
    comparisonCategory("boost", "Boost economy", 5, ...boost, `${boostRaw[0].toFixed(0)}% vs ${boostRaw[1].toFixed(0)}% pickup efficiency`),
  ];
  const weighted = (team: 0 | 1) =>
    categories.reduce(
      (total, category) =>
        total + (team === 0 ? category.blue : category.orange) * category.weight / 100,
      0,
    );
  const blueScore = weighted(0);
  const orangeScore = weighted(1);
  const scoreDifference = Math.abs(blueScore - orangeScore);
  const activeSeconds = tactical.possession.liveSeconds;
  const resolvedContacts = tactical.contacts.filter((contact) => contact.playerId).length;
  const sufficient = activeSeconds >= 60 && resolvedContacts >= 4;
  return {
    verdict: !sufficient
      ? "INSUFFICIENT EVIDENCE"
      : scoreDifference < 6
        ? "EVEN"
        : blueScore > orangeScore ? "BLUE" : "ORANGE",
    blueScore,
    orangeScore,
    scoreDifference,
    activeSeconds,
    resolvedContacts,
    categories,
  };
}

export function buildPostMatchReport(
  tactical: TacticalAnalysis,
  dataset: ReplayAnalysisDataset,
  stats: PlayerReplayStats[],
  matchEvents: MatchEvent[],
  _rotations: RotationAnalysis = EMPTY_ROTATION_ANALYSIS,
  boostPads: ReplayBoostPad[] = [],
  shotDanger: ShotDanger[] = [],
): PostMatchReport {
  const goals = matchEvents.filter((event) => event.kind === "goal");
  const score = goals.reduce(
    (result, goal) => {
      result[goal.isTeamZero === false ? 1 : 0] += 1;
      return result;
    },
    [0, 0],
  );
  const insights = computePlayerInsights(dataset, tactical);
  const boostEfficiency = computeBoostEfficiency(boostPads, dataset);
  const boostProfiles = computeBoostProfiles(dataset);
  const players = stats.map((player) =>
    playerReport(
      player,
      tactical,
      dataset,
      insights[player.id],
      boostEfficiency[player.id],
      boostProfiles[player.id]?.averageBoost ?? 0,
    ),
  );
  const teamComparison = buildTeamComparison(
    tactical,
    stats,
    score as [number, number],
    insights,
    boostEfficiency,
  );
  const blueControl = tactical.possession.bluePercent;
  const orangeControl = tactical.possession.orangePercent;
  const possessionLeader =
    tactical.possession.controlCoveragePercent < 30 ||
    Math.abs(blueControl - orangeControl) < 4
      ? null
      : blueControl > orangeControl
        ? 0
        : 1;
  const strengths: ReportSignal[] = [];
  const errors: ReportSignal[] = [];
  const expectedGoals: [number, number] = [
    teamExpectedGoals(shotDanger, 0),
    teamExpectedGoals(shotDanger, 1),
  ];
  ([0, 1] as const).forEach((team) => {
    const delta = score[team] - expectedGoals[team];
    if (expectedGoals[team] < 0.3) return;
    const teamLabel = team === 0 ? "Blue" : "Orange";
    if (delta >= 0.75) {
      strengths.push({
        label: `${teamLabel} finishing`,
        detail: `Scored ${score[team]} goal(s) from ${expectedGoals[team].toFixed(2)} xG — clinical finishing above shot quality`,
        tone: "positive",
      });
    } else if (delta <= -0.75) {
      errors.push({
        label: `${teamLabel} finishing`,
        detail: `Scored ${score[team]} goal(s) from ${expectedGoals[team].toFixed(2)} xG — underperforming shot quality created`,
        tone: "warning",
      });
    }
  });
  if (possessionLeader !== null) {
    strengths.push({
      label: `${possessionLeader === 0 ? "Blue" : "Orange"} control`,
      detail: `${Math.max(blueControl, orangeControl).toFixed(0)}% of active time under confirmed close control`,
      tone: "positive",
    });
  }
  const centers = tactical.events.filter(
    (event) => event.kind === "center" && event.evidence !== "review_candidate",
  );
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
  const derivedMoments: PostMatchMoment[] = [];
  for (const event of tactical.events) {
    if (
      event.confidence < 0.72 ||
      event.evidence === "review_candidate" ||
      !["turnover", "center"].includes(event.kind)
    ) {
      continue;
    }
    derivedMoments.push({
      id: event.id,
      time: event.time,
      team: event.team,
      label:
        event.kind === "turnover"
          ? "Change of possession"
          : event.kind === "center"
            ? "Attack"
            : "Review",
      detail: event.label,
      tone: "neutral",
    });
  }
  moments.push(...derivedMoments.slice(0, 5));
  moments.push(
    ...tactical.fifties
      .filter(
        (fifty) =>
          fifty.dangerConceded ||
          (fifty.result === "won" && fifty.followUpSecured),
      )
      .slice(0, 3)
      .map((fifty) => ({
        id: fifty.id,
        time: fifty.time,
        team: fifty.team,
        label: fifty.dangerConceded ? "Fifty lost" : "Fifty won",
        detail: `${fifty.playerName} · ${fifty.context}${fifty.lastMan ? " · last man" : ""}`,
        tone: fifty.dangerConceded
          ? ("warning" as const)
          : ("positive" as const),
      })),
  );
  moments.sort((left, right) => left.time - right.time);
  const supportedActions = tactical.events.filter(
    (event) => event.evidence !== "review_candidate",
  ).length;
  const totalContacts = tactical.contacts.length;
  const resolvedContacts = tactical.contacts.filter(
    (contact) => contact.playerId,
  ).length;
  const highConfidenceContacts = tactical.contacts.filter(
    (contact) => contact.playerId && contact.confidence >= 0.72,
  ).length;
  const exactContacts = tactical.contacts.filter(
    (contact) => contact.source === "native-attributed",
  ).length;

  const winner =
    score[0] === score[1] ? null : score[0] > score[1] ? "blue" : "orange";
  return {
    version: 4,
    headline:
      winner === null
        ? `Even match · ${score[0]}–${score[1]}`
        : `${winner === "blue" ? "Blue" : "Orange"} win · ${score[0]}–${score[1]}`,
    summary:
      supportedActions || tactical.fifties.length
        ? `${supportedActions} supported actions · ${tactical.fifties.length} fifties`
        : "Insufficient evidence",
    dataQuality: {
      nativePercent: 100,
      exactContactPercent: totalContacts
        ? (exactContacts / totalContacts) * 100
        : 0,
      contactResolutionPercent: totalContacts
        ? (resolvedContacts / totalContacts) * 100
        : 0,
      highConfidenceContactPercent: totalContacts
        ? (highConfidenceContacts / totalContacts) * 100
        : 0,
      controlCoveragePercent: tactical.possession.controlCoveragePercent,
    },
    strengths,
    errors,
    moments,
    players,
    teamComparison,
  };
}
