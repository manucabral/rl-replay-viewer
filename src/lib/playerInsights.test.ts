import { describe, expect, it } from "vitest";
import {
  computeBoostEfficiency,
  computeBoostProfiles,
  computePlayerInsights,
} from "./playerInsights";
import type { ReplayAnalysisDataset, ReplayAnalysisTrack } from "./binaryMotion";
import { EMPTY_TACTICAL_ANALYSIS, type TacticalAnalysis } from "./tacticalAnalysis";
import type { ReplayBoostPad } from "@rlrml/player";

describe("computePlayerInsights", () => {
  it("splits time by third and flags supersonic samples", () => {
    const track: ReplayAnalysisTrack = {
      id: "one",
      name: "Player",
      team: 0,
      stride: 7,
      samples: new Float32Array([
        // time, x, y, z, speed, boost, isBoosting
        0, 0, 0, -4000, 2300, 80, 1,
        1, 0, 0, 0, 1000, 60, 0,
        2, 0, 0, 4000, 800, 50, 0,
      ]),
    };
    const dataset: ReplayAnalysisDataset = {
      duration: 2,
      ball: new Float32Array(),
      ballStride: 5,
      players: [track],
    };
    const tactical: TacticalAnalysis = {
      ...EMPTY_TACTICAL_ANALYSIS,
      attackDirection: { blue: 1, orange: -1 },
    };
    const insights = computePlayerInsights(dataset, tactical);
    const insight = insights.one;
    expect(insight.defensiveThirdPercent).toBeCloseTo((1 / 3) * 100);
    expect(insight.neutralThirdPercent).toBeCloseTo((1 / 3) * 100);
    expect(insight.offensiveThirdPercent).toBeCloseTo((1 / 3) * 100);
    expect(insight.supersonicPercent).toBeCloseTo((1 / 3) * 100);
    expect(insight.distanceMeters).toBeCloseTo(80);
  });
});

describe("computeBoostProfiles", () => {
  it("measures active-play boost ranges without countdown samples", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 4,
      liveIntervals: [{ start: 1, end: 4 }],
      ball: new Float32Array(),
      ballStride: 5,
      players: [{
        id: "one",
        name: "Player",
        team: 0,
        stride: 7,
        samples: new Float32Array([
          0, 0, 0, 0, 0, 100, 0,
          1, 0, 0, 0, 0, 0, 0,
          2, 0, 0, 0, 0, 20, 0,
          3, 0, 0, 0, 0, 50, 0,
          4, 0, 0, 0, 0, 100, 0,
        ]),
      }],
    };
    const profile = computeBoostProfiles(dataset).one;
    expect(profile.averageBoost).toBeCloseTo(42.5);
    expect(profile.zeroBoostPercent).toBe(25);
    expect(profile.lowBoostPercent).toBe(50);
    expect(profile.fullBoostPercent).toBe(25);
    expect(profile.lowBoostSeconds).toBeCloseTo(2);
    expect(profile.boostUsed).toBeCloseTo(0);
    expect(profile.rangePercents).toEqual([50, 0, 25, 25]);
  });
});

describe("computeBoostEfficiency", () => {
  it("measures actual cap overflow for large and small pads", () => {
    const track: ReplayAnalysisTrack = {
      id: "one",
      name: "Player",
      team: 0,
      stride: 7,
      samples: new Float32Array([
        0, 0, 0, 0, 0, 80, 0,
        5, 0, 0, 0, 0, 80, 0,
      ]),
    };
    const dataset: ReplayAnalysisDataset = {
      duration: 5,
      ball: new Float32Array(),
      ballStride: 5,
      players: [track],
    };
    const boostPads: ReplayBoostPad[] = [
      {
        index: 0,
        padId: "big-0",
        size: "big",
        position: { x: 0, y: 0, z: 0 },
        events: [{ time: 0, frame: 0, available: false, playerId: "one" }],
      },
      {
        index: 1,
        padId: "small-0",
        size: "small",
        position: { x: 0, y: 0, z: 0 },
        events: [{ time: 5, frame: 0, available: false, playerId: "one" }],
      },
    ];
    const efficiency = computeBoostEfficiency(boostPads, dataset);
    expect(efficiency.one.bigPadPickups).toBe(1);
    expect(efficiency.one.smallPadPickups).toBe(1);
    expect(efficiency.one.wastedPickups).toBe(1);
    expect(efficiency.one.wastedUnits).toBeCloseTo(80);
    expect(efficiency.one.gainedUnits).toBeCloseTo(32);
    expect(efficiency.one.efficiencyPercent).toBeCloseTo((32 / 112) * 100);
  });
});
