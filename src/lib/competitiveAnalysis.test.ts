import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import { analyzeCompetitiveReplay } from "./competitiveAnalysis";
import { EMPTY_TACTICAL_ANALYSIS } from "./tacticalAnalysis";

describe("competitive analysis", () => {
  it("classifies shot danger, touch outcome and demo consequence", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 8,
      liveIntervals: [{ start: 0, end: 8 }],
      ballStride: 5,
      ball: new Float32Array([
        0, 0, 93, 0, 0,
        2, 0, 100, 2500, 1500,
        4, 0, 100, 4200, 1800,
        6, 0, 93, 1000, 800,
        8, 0, 93, 0, 0,
      ]),
      players: [
        {
          id: "blue",
          name: "Blue",
          team: 0,
          stride: 7,
          samples: new Float32Array([
            0, 0, 90, 0, 1200, 50, 0,
            8, 0, 90, 3000, 1200, 30, 0,
          ]),
        },
        {
          id: "orange",
          name: "Orange",
          team: 1,
          stride: 7,
          samples: new Float32Array([
            0, 3000, 90, 4500, 1000, 40, 0,
            8, 3000, 90, 4500, 1000, 20, 0,
          ]),
        },
      ],
    };
    const tactical = {
      ...EMPTY_TACTICAL_ANALYSIS,
      contacts: [
        {
          id: "touch",
          time: 2,
          team: 0,
          playerId: "blue",
          playerName: "Blue",
          position: { x: 0, z: 2500 },
        },
      ],
      possessionSegments: [{ start: 5.2, end: 6, team: 0, playerId: "blue" }],
    } as typeof EMPTY_TACTICAL_ANALYSIS;
    const replay = {
      timelineEvents: [
        {
          id: "shot",
          time: 2,
          kind: "shot",
          playerId: "blue",
          playerName: "Blue",
          isTeamZero: true,
          shot: {
            ball_speed: 1900,
            ball_speed_toward_goal: 1850,
            ball_goal_alignment: 0.95,
            distance_to_goal_line: 2200,
            projected_goal_line_crossing: { inside_goal_mouth: true },
          },
        },
        {
          id: "save",
          time: 3,
          kind: "save",
          playerId: "orange",
          isTeamZero: false,
        },
        {
          id: "demo",
          time: 5,
          kind: "demo",
          playerId: "blue",
          secondaryPlayerId: "orange",
          isTeamZero: true,
        },
        {
          id: "follow-shot",
          time: 6,
          kind: "shot",
          playerId: "blue",
          isTeamZero: true,
        },
      ],
    } as never;
    const analysis = analyzeCompetitiveReplay(dataset, tactical, replay);
    expect(analysis.version).toBe(3);
    expect(analysis.touchOutcomes.every((touch) => Number.isFinite(touch.valueAdded))).toBe(true);
    expect(analysis.shotDanger[0]).toMatchObject({
      onTarget: true,
      result: "save",
    });
    expect(["high", "open-net"]).toContain(analysis.shotDanger[0].level);
    expect(analysis.shotDanger[0].xg).toBeGreaterThan(0.5);
    expect(analysis.shotDanger[0].xg).toBeLessThanOrEqual(1);
    expect(analysis.touchOutcomes[0].kind).toBe("shot");
    expect(analysis.demoImpact[0]).toMatchObject({
      consequence: "shot",
      victimId: "orange",
    });
    expect(analysis.nextGoalProbabilities.length).toBeGreaterThan(0);
    expect(
      analysis.nextGoalProbabilities[0].blueGoal +
        analysis.nextGoalProbabilities[0].orangeGoal +
        analysis.nextGoalProbabilities[0].neutral,
    ).toBeCloseTo(1, 6);
  });
});
