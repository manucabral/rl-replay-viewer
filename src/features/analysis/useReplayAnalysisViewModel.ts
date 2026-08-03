import { useMemo } from "react";
import type { ReplayModel, ReplayPlayerInfo } from "@rlrml/player";
import type { ReplayAnalysisDataset } from "../../lib/binaryMotion";
import {
  analyzeCoaching,
  type CoachingAnalysis,
} from "../../lib/coachingAnalysis";
import {
  analyzeCompetitiveReplay,
  teamExpectedGoals,
  type CompetitiveAnalysis,
} from "../../lib/competitiveAnalysis";
import {
  computePlayerInsights,
  resolveBoostEfficiency,
} from "../../lib/playerInsights";
import {
  deriveReplayStats,
  type PlayerReplayStats,
} from "../../lib/replayStats";
import type { RotationAnalysis } from "../../lib/rotationAnalysis";
import type { TacticalAnalysis } from "../../lib/tacticalAnalysis";

type ReplayWithComputedAnalysis = ReplayModel & {
  coachingAnalysis?: CoachingAnalysis;
  competitiveAnalysis?: CompetitiveAnalysis;
};

export interface TeamCompareRow {
  label: string;
  blue: number;
  orange: number;
  format?: (value: number) => string;
}

interface ReplayAnalysisViewModelOptions {
  replay: ReplayModel;
  roster: ReplayPlayerInfo[];
  analysis: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  rotations: RotationAnalysis;
}

export function useReplayAnalysisViewModel({
  replay,
  roster,
  analysis,
  tactical,
  rotations,
}: ReplayAnalysisViewModelOptions) {
  const stats = useMemo(() => deriveReplayStats(replay), [replay]);
  const coaching = useMemo(() => {
    const precomputed = (replay as ReplayWithComputedAnalysis).coachingAnalysis;
    return precomputed?.version === 2 && rotations.version === 4
      ? precomputed
      : analyzeCoaching(analysis, tactical, rotations, replay.timelineEvents);
  }, [analysis, replay, rotations, tactical]);
  const competitive = useMemo(() => {
    const precomputed = (replay as ReplayWithComputedAnalysis)
      .competitiveAnalysis;
    return precomputed?.version === 3
      ? precomputed
      : analyzeCompetitiveReplay(analysis, tactical, replay);
  }, [analysis, replay, tactical]);
  const insights = useMemo(
    () => computePlayerInsights(analysis, tactical),
    [analysis, tactical],
  );
  const boostEfficiency = useMemo(
    () => resolveBoostEfficiency(replay, analysis, tactical),
    [analysis, replay, tactical],
  );
  const rosterById = useMemo(
    () => new Map(roster.map((player) => [player.id, player])),
    [roster],
  );
  const reviewEvents = useMemo(
    () =>
      replay.timelineEvents.filter((event) =>
        ["goal", "shot", "save", "demo"].includes(event.kind),
      ),
    [replay.timelineEvents],
  );

  const comparisons = useMemo(() => {
    const score = [0, 1].map((team) =>
      stats
        .filter((player) => (player.isTeamZero ? 0 : 1) === team)
        .reduce((total, player) => total + player.goals, 0),
    );
    const teamStatTotals = ([0, 1] as const).map((team) => {
      const players = stats.filter(
        (player) => (player.isTeamZero ? 0 : 1) === team,
      );
      const sum = (field: keyof PlayerReplayStats) =>
        players.reduce(
          (total, player) => total + (player[field] as number),
          0,
        );
      const shots = sum("shots");
      const goals = sum("goals");
      return {
        goals,
        shots,
        shootingPercent: shots > 0 ? (goals / shots) * 100 : 0,
        saves: sum("saves"),
        assists: sum("assists"),
        demos: sum("demos"),
        boostUsed: sum("boostUsed"),
        boostPickups: sum("boostPickups"),
      };
    });
    const teamTotalRows: TeamCompareRow[] = [
      { label: "GOALS", blue: teamStatTotals[0].goals, orange: teamStatTotals[1].goals },
      { label: "SHOTS", blue: teamStatTotals[0].shots, orange: teamStatTotals[1].shots },
      {
        label: "SHOOTING %",
        blue: teamStatTotals[0].shootingPercent,
        orange: teamStatTotals[1].shootingPercent,
        format: (value) => `${value.toFixed(0)}%`,
      },
      { label: "SAVES", blue: teamStatTotals[0].saves, orange: teamStatTotals[1].saves },
      { label: "ASSISTS", blue: teamStatTotals[0].assists, orange: teamStatTotals[1].assists },
      { label: "DEMOS", blue: teamStatTotals[0].demos, orange: teamStatTotals[1].demos },
      { label: "BOOST USED", blue: teamStatTotals[0].boostUsed, orange: teamStatTotals[1].boostUsed },
      { label: "BOOST PADS", blue: teamStatTotals[0].boostPickups, orange: teamStatTotals[1].boostPickups },
    ];
    const dangerousShots = [0, 1].map(
      (team) =>
        competitive.shotDanger.filter(
          (shot) =>
            shot.team === team &&
            (shot.level === "high" || shot.level === "open-net"),
        ).length,
    );
    const escapes = [0, 1].map(
      (team) =>
        competitive.defensiveSequences.filter(
          (sequence) =>
            sequence.defendingTeam === team && sequence.result === "escaped",
        ).length,
    );
    const fifties = tactical.fiftySummary;
    const expectedGoals = [0, 1].map((team) =>
      teamExpectedGoals(competitive.shotDanger, team as 0 | 1),
    );
    const costlyTurnovers = [0, 1].map(
      (team) =>
        competitive.costlyTurnovers.filter((turnover) => turnover.team === team)
          .length,
    );
    const peakNextGoal = [0, 1].map((team) =>
      competitive.nextGoalProbabilities.reduce(
        (peak, sample) =>
          Math.max(peak, team === 0 ? sample.blueGoal : sample.orangeGoal),
        0,
      ) * 100,
    );
    const matchImpactRows: TeamCompareRow[] = [
      {
        label: "EXPECTED GOALS (xG)",
        blue: expectedGoals[0],
        orange: expectedGoals[1],
        format: (value) => value.toFixed(2),
      },
      {
        label: "GOALS - xG",
        blue: score[0] - expectedGoals[0],
        orange: score[1] - expectedGoals[1],
        format: (value) => (value >= 0 ? `+${value.toFixed(2)}` : value.toFixed(2)),
      },
      { label: "HIGH-DANGER SHOTS", blue: dangerousShots[0], orange: dangerousShots[1] },
      { label: "FIFTIES WON", blue: fifties[0].won, orange: fifties[1].won },
      { label: "FIFTIES NEUTRAL", blue: fifties[0].neutral, orange: fifties[1].neutral },
      { label: "FIFTIES LOST", blue: fifties[0].lost, orange: fifties[1].lost },
      { label: "DEFENSIVE ESCAPES", blue: escapes[0], orange: escapes[1] },
      { label: "COSTLY TURNOVERS", blue: costlyTurnovers[0], orange: costlyTurnovers[1] },
      {
        label: "PEAK NEXT-GOAL (10S)",
        blue: peakNextGoal[0],
        orange: peakNextGoal[1],
        format: (value) => `${value.toFixed(0)}%`,
      },
    ];
    const production = coaching.production;
    const possession = coaching.possession;
    const teamProductionRows: TeamCompareRow[] = [
      {
        label: "CONVERSION %",
        blue: production[0].conversionPercent,
        orange: production[1].conversionPercent,
        format: (value) => `${value.toFixed(0)}%`,
      },
      { label: "SAVES", blue: production[0].saves, orange: production[1].saves },
      { label: "DEMOS", blue: production[0].demos, orange: production[1].demos },
      { label: "PASSES", blue: production[0].passes, orange: production[1].passes },
      { label: "CENTERS", blue: production[0].centers, orange: production[1].centers },
      { label: "POSSESSIONS", blue: possession[0].possessions, orange: possession[1].possessions },
      {
        label: "AVG CONTROL (S)",
        blue: possession[0].averageSeconds,
        orange: possession[1].averageSeconds,
        format: (value) => value.toFixed(1),
      },
      { label: "QUICK TURNOVERS", blue: possession[0].quickTurnovers, orange: possession[1].quickTurnovers },
      { label: "FIFTIES WON", blue: fifties[0].won, orange: fifties[1].won },
      { label: "FIFTIES NEUTRAL", blue: fifties[0].neutral, orange: fifties[1].neutral },
      { label: "FIFTIES LOST", blue: fifties[0].lost, orange: fifties[1].lost },
      { label: "FOLLOW-UPS", blue: fifties[0].followUps, orange: fifties[1].followUps },
    ];
    return { score, teamTotalRows, matchImpactRows, teamProductionRows };
  }, [coaching, competitive, stats, tactical.fiftySummary]);

  const matchFormat =
    rotations.format === "doubles"
      ? "2v2 DOUBLES"
      : rotations.format === "standard"
        ? "3v3 STANDARD"
        : rotations.teamSize
          ? `${rotations.teamSize}v${rotations.teamSize}`
          : "FORMAT UNKNOWN";

  return {
    stats,
    coaching,
    competitive,
    insights,
    boostEfficiency,
    rosterById,
    reviewEvents,
    matchFormat,
    ...comparisons,
  };
}
