import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import type { PlayerReplayStats } from "./replayStats";
import type { TacticalAnalysis } from "./tacticalAnalysis";
import { buildPostMatchReport, buildTeamComparison } from "./postMatchReport";

describe("post-match report", () => {
  it("creates player recommendations and important moments", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 10,
      ballStride: 5,
      ball: new Float32Array([0, 0, 100, 0, 0]),
      players: [{
        id: "blue",
        name: "Blue",
        team: 0,
        stride: 7,
        samples: new Float32Array([
          0, 0, 100, 0, 1000, 15, 0,
          10, 100, 100, 100, 1200, 10, 0,
        ]),
      }],
    };
    const tactical: TacticalAnalysis = {
      version: 5,
      events: [{
        id: "double",
        time: 4,
        kind: "double_commit",
        team: 0,
        playerId: "blue",
        playerName: "Blue",
        secondaryPlayerId: "mate",
        secondaryPlayerName: "Mate",
        label: "Double commit",
        confidence: 0.8,
        evidence: "review_candidate",
        evidenceDetail: "Positional overlap only.",
        position: { x: 0, z: 0 },
      }],
      contacts: [],
      fifties: [],
      fiftySummary: [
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
      ],
      plays: [],
      possessionSegments: [],
      possession: {
        blueSeconds: 6,
        orangeSeconds: 4,
        neutralSeconds: 0,
        liveSeconds: 10,
        bluePercent: 60,
        orangePercent: 40,
        neutralPercent: 0,
        controlCoveragePercent: 100,
      },
      attackDirection: { blue: 1, orange: -1 },
      heatmaps: {
        columns: 1,
        rows: 1,
        blue: [1],
        orange: [1],
        ball: [1],
        pressure: [1],
        players: {},
        maxima: { blue: 1, orange: 1, ball: 1, pressure: 1, players: {} },
      },
    };
    const stats: PlayerReplayStats[] = [{
      id: "blue",
      name: "Blue",
      isTeamZero: true,
      score: 321,
      goals: 1,
      assists: 0,
      shots: 2,
      saves: 0,
      demos: 0,
      deaths: 0,
      boostPickups: 0,
      bigBoostPickups: 0,
      boostUsed: 50,
      maxSpeedKph: 70,
      shootingPercent: 50,
      averageShotSpeedKph: 90,
      maxShotSpeedKph: 90,
    }];
    const report = buildPostMatchReport(tactical, dataset, stats, [{
      id: "goal",
      time: 8,
      kind: "goal",
      playerId: "blue",
      playerName: "Blue",
      isTeamZero: true,
    }]);
    expect(report.headline).toContain("1–0");
    expect(
      report.players[0].errors.some((item) => item.label === "Double commit"),
    ).toBe(false);
    expect(report.players[0].nativeScore).toBe(321);
    expect(report.players[0].recommendations.length).toBeGreaterThan(0);
    expect(report.moments.some((moment) => moment.label === "Goal")).toBe(true);
    expect(report.version).toBe(4);
    expect(report.teamComparison.verdict).toBe("INSUFFICIENT EVIDENCE");
    expect(report.players[0].metrics.contacts).toBe(0);

    const manyGoals = Array.from({ length: 13 }, (_, index) => ({
      id: `goal-${index}`,
      time: index + 1,
      kind: "goal",
      playerId: "blue",
      playerName: "Blue",
      isTeamZero: true,
    }));
    const reportWithManyGoals = buildPostMatchReport(
      tactical,
      dataset,
      stats,
      manyGoals,
    );
    expect(
      reportWithManyGoals.moments.filter((moment) => moment.label === "Goal"),
    ).toHaveLength(13);
  });

  it("gates the weighted verdict and exposes every category", () => {
    const tactical = {
      possession: {
        liveSeconds: 61,
        blueSeconds: 40,
        orangeSeconds: 21,
        bluePercent: 66,
        orangePercent: 34,
      },
      contacts: Array.from({ length: 4 }, () => ({ playerId: "blue" })),
      events: [],
    } as unknown as TacticalAnalysis;
    const stats = [
      {
        id: "blue", isTeamZero: true, goals: 2, assists: 1, shots: 5, saves: 1,
      },
      {
        id: "orange", isTeamZero: false, goals: 0, assists: 0, shots: 1, saves: 0,
      },
    ] as PlayerReplayStats[];
    const comparison = buildTeamComparison(
      tactical,
      stats,
      [2, 0],
      {
        blue: { offensiveThirdPercent: 55 },
        orange: { offensiveThirdPercent: 15 },
      } as never,
      {},
    );
    expect(comparison.categories.map((category) => category.weight)).toEqual([
      30, 20, 15, 10, 10, 10, 5,
    ]);
    expect(comparison.verdict).toBe("BLUE");
  });
});
