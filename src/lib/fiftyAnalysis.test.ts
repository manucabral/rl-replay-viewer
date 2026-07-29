import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import type { ReplayContact } from "./contactAnalysis";
import { analyzeFifties, summarizeFifties } from "./fiftyAnalysis";

function samples(
  points: Array<[number, number, number, number, number, number]>,
) {
  return new Float32Array(
    points.flatMap(([time, x, y, z, speed, boost]) => [
      time, x, y, z, speed, boost, 0,
    ]),
  );
}

function contact(
  id: string,
  time: number,
  team: 0 | 1,
  playerId: string,
): ReplayContact {
  return {
    id,
    time,
    frame: Math.round(time * 30),
    team,
    playerId,
    playerName: playerId,
    position: { x: 0, z: 0 },
    dodgeContact: false,
    contactGap: 0,
    attributionDistance: 40,
    confidence: 1,
    source: "native-attributed",
  };
}

describe("fifty analysis", () => {
  it("separates a native contested touch from a free touch", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 4,
      liveIntervals: [{ start: 0, end: 4 }],
      liveDuration: 4,
      ballStride: 5,
      ball: new Float32Array([
        0, 0, 93, 0, 0,
        1, 0, 93, 0, 600,
        2, 0, 93, 900, 1000,
        3, 0, 93, 1700, 900,
        4, 2000, 93, 2500, 800,
      ]),
      players: [
        {
          id: "blue",
          name: "blue",
          team: 0,
          stride: 7,
          samples: samples([
            [0, 0, 90, -800, 1200, 40],
            [1, 0, 90, -80, 1500, 22],
            [2, 0, 90, 600, 1200, 18],
            [4, 1900, 90, 2400, 900, 8],
          ]),
        },
        {
          id: "orange",
          name: "orange",
          team: 1,
          stride: 7,
          samples: samples([
            [0, 0, 90, 800, 1200, 35],
            [1, 0, 90, 80, 1500, 20],
            [2, 0, 90, 900, 900, 15],
            [4, -2000, 90, -2500, 800, 10],
          ]),
        },
      ],
    };
    const fifties = analyzeFifties(
      dataset,
      [
        contact("blue-touch", 1, 0, "blue"),
        contact("orange-touch", 1.18, 1, "orange"),
        contact("blue-follow", 1.65, 0, "blue"),
        contact("free-touch", 3.8, 0, "blue"),
      ],
      { blue: 1, orange: -1 },
    );

    expect(fifties).toHaveLength(2);
    expect(fifties[0]).toMatchObject({
      playerId: "blue",
      opponentId: "orange",
      result: "won",
      followUpSecured: true,
      evidence: "native",
    });
    expect(summarizeFifties(fifties, 0)).toMatchObject({
      total: 1,
      won: 1,
      followUps: 1,
    });
    expect(summarizeFifties(fifties, 1)).toMatchObject({
      total: 1,
      lost: 1,
    });
  });

  it("detects a physics-supported contest without a second touch marker", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 2,
      liveIntervals: [{ start: 0, end: 2 }],
      ballStride: 5,
      ball: new Float32Array([
        0, 0, 93, 1000, 0,
        1, 0, 93, 1000, 200,
        2, 0, 93, 1000, 200,
      ]),
      players: [
        {
          id: "blue", name: "blue", team: 0, stride: 7,
          samples: samples([[0, 0, 90, 700, 1200, 12], [2, 0, 90, 1000, 900, 8]]),
        },
        {
          id: "orange", name: "orange", team: 1, stride: 7,
          samples: samples([[0, 0, 90, 1300, 1600, 30], [2, 0, 90, 1000, 900, 25]]),
        },
      ],
    };
    const fifties = analyzeFifties(
      dataset,
      [contact("blue-touch", 1, 0, "blue")],
      { blue: 1, orange: -1 },
    );
    expect(fifties).toHaveLength(2);
    expect(fifties[0]).toMatchObject({
      result: "neutral",
      evidence: "physics-derived",
    });
  });
});
