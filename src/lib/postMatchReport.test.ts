import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import type { PlayerReplayStats } from "./replayStats";
import type { TacticalAnalysis } from "./tacticalAnalysis";
import { buildPostMatchReport } from "./postMatchReport";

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
      version: 3,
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
        position: { x: 0, z: 0 },
      }],
      contacts: [],
      plays: [],
      possessionSegments: [],
      possession: {
        blueSeconds: 6,
        orangeSeconds: 4,
        neutralSeconds: 0,
        bluePercent: 60,
        orangePercent: 40,
      },
      attackDirection: { blue: 1, orange: -1 },
      heatmaps: {
        columns: 1,
        rows: 1,
        blue: [1],
        orange: [1],
        ball: [1],
        pressure: [1],
        maxima: { blue: 1, orange: 1, ball: 1, pressure: 1 },
      },
    };
    const stats: PlayerReplayStats[] = [{
      id: "blue",
      name: "Blue",
      isTeamZero: true,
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
    ).toBe(true);
    expect(report.players[0].recommendations.length).toBeGreaterThan(0);
    expect(report.moments.some((moment) => moment.label === "Goal")).toBe(true);
  });
});
