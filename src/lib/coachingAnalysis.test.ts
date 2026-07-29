import { describe, expect, it } from "vitest";
import type { ReplayTimelineEvent } from "@rlrml/player";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import { analyzeCoaching } from "./coachingAnalysis";
import type { RotationAnalysis } from "./rotationAnalysis";
import type { TacticalAnalysis } from "./tacticalAnalysis";

function playerSamples(
  points: Array<
    [time: number, x: number, y: number, z: number, speed: number, boost: number]
  >,
) {
  return new Float32Array(
    points.flatMap(([time, x, y, z, speed, boost]) => [
      time,
      x,
      y,
      z,
      speed,
      boost,
      0,
    ]),
  );
}

describe("coaching analysis", () => {
  it("builds reviewable kickoff, challenge, recovery and team-play signals", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 6,
      liveIntervals: [{ start: 0, end: 6 }],
      liveDuration: 6,
      ballStride: 5,
      ball: new Float32Array([
        0, 0, 93, 0, 0,
        1, 0, 93, 100, 300,
        2, 0, 93, 400, 500,
        3, 0, 93, 1000, 700,
        4, 0, 93, 1900, 800,
        5, 0, 93, 2200, 800,
        6, 0, 93, 2500, 800,
      ]),
      boostPads: [],
      players: [
        {
          id: "blue",
          name: "Blue",
          team: 0,
          stride: 7,
          samples: playerSamples([
            [0, 0, 0, -900, 500, 33],
            [1, 0, 400, -300, 900, 25],
            [2, 0, 500, 200, 1200, 20],
            [3, 0, 100, 800, 500, 18],
            [4, 0, 90, 1400, 1200, 12],
            [5, 0, 90, 1900, 1300, 10],
            [6, 0, 90, 2200, 1400, 8],
          ]),
        },
        {
          id: "orange",
          name: "Orange",
          team: 1,
          stride: 7,
          samples: playerSamples([
            [0, 0, 90, 900, 500, 33],
            [1, 0, 90, 350, 800, 25],
            [2, 0, 90, 500, 900, 20],
            [3, 0, 90, 1300, 900, 18],
            [4, 0, 90, 2100, 900, 16],
            [5, 0, 90, 2600, 900, 14],
            [6, 0, 90, 3000, 900, 12],
          ]),
        },
      ],
    };
    const tactical: TacticalAnalysis = {
      version: 5,
      events: [
        {
          id: "challenge",
          time: 2,
          kind: "challenge",
          team: 0,
          playerId: "blue",
          playerName: "Blue",
          secondaryPlayerId: "orange",
          secondaryPlayerName: "Orange",
          label: "Real challenge: Blue",
          confidence: 0.9,
          position: { x: 0, z: 400 },
        },
        {
          id: "pass",
          time: 4,
          kind: "pass",
          team: 0,
          playerId: "blue",
          playerName: "Blue",
          label: "Blue pass",
          confidence: 0.85,
          position: { x: 0, z: 1900 },
        },
      ],
      contacts: [
        {
          id: "contact",
          time: 2,
          frame: 20,
          team: 0,
          playerId: "blue",
          playerName: "Blue",
          position: { x: 0, z: 400 },
          dodgeContact: true,
          contactGap: 0,
          attributionDistance: 10,
          confidence: 1,
          source: "native-attributed",
        },
      ],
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
      possessionSegments: [
        { start: 2.4, end: 5, team: 0, playerId: "blue" },
      ],
      possession: {
        blueSeconds: 2.6,
        orangeSeconds: 0,
        neutralSeconds: 3.4,
        liveSeconds: 6,
        bluePercent: 43.3,
        orangePercent: 0,
        neutralPercent: 56.7,
        controlCoveragePercent: 43.3,
      },
      attackDirection: { blue: 1, orange: -1 },
      heatmaps: {
        columns: 1,
        rows: 1,
        blue: [1],
        orange: [1],
        ball: [1],
        pressure: [1],
        players: { blue: [1], orange: [1] },
        maxima: {
          blue: 1,
          orange: 1,
          ball: 1,
          pressure: 1,
          players: { blue: 1, orange: 1 },
        },
      },
    };
    const rotations: RotationAnalysis = {
      version: 2,
      sampleInterval: 0.4,
      teamSize: 1,
      format: "duel",
      segments: [
        {
          playerId: "blue",
          playerName: "Blue",
          team: 0,
          role: "first",
          start: 0,
          end: 6,
        },
      ],
      findings: [],
      players: [],
    };
    const timeline: ReplayTimelineEvent[] = [
      { time: 3, kind: "shot", isTeamZero: true, playerName: "Blue" },
      { time: 5, kind: "goal", isTeamZero: true, playerName: "Blue" },
    ];

    const analysis = analyzeCoaching(
      dataset,
      tactical,
      rotations,
      timeline,
    );

    expect(analysis.kickoffs).toHaveLength(1);
    expect(analysis.kickoffs[0].result).toBe("BLUE WIN");
    expect(analysis.challenges[0]).toMatchObject({
      result: "WON",
      role: "first",
      approach: "DODGE CHALLENGE",
    });
    expect(analysis.recoveries[0]).toMatchObject({
      playerName: "Blue",
      recoverySeconds: 1,
      rating: "QUICK",
    });
    expect(analysis.production[0]).toMatchObject({
      shots: 1,
      goals: 1,
      passes: 1,
      conversionPercent: 100,
    });
    expect(analysis.possession[0].offensivePressureSeconds).toBeGreaterThan(0);
    expect(analysis.players[0].averageBallDistanceMeters).toBeGreaterThan(0);
    expect(analysis.goals[0].leadIn).toContain("Blue pass");
  });
});
