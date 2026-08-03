import { describe, expect, it } from "vitest";
import { computeShotXg, summarizeExpectedGoals } from "./expectedGoals";

const baseline = {
  distanceMeters: 20,
  speedKph: 70,
  alignment: 0.5,
  defendersGoalSide: 1,
  onTarget: true,
};

describe("computeShotXg", () => {
  it("returns a probability in [0, 1]", () => {
    const xg = computeShotXg(baseline);
    expect(xg).toBeGreaterThanOrEqual(0);
    expect(xg).toBeLessThanOrEqual(1);
  });

  it("rates an open-net close-range shot as high probability", () => {
    const xg = computeShotXg({
      distanceMeters: 5,
      speedKph: 100,
      alignment: 1,
      defendersGoalSide: 0,
      onTarget: true,
    });
    expect(xg).toBeGreaterThan(0.75);
  });

  it("rates a tight-angle long-range shot as low probability", () => {
    const xg = computeShotXg({
      distanceMeters: 50,
      speedKph: 40,
      alignment: 0.2,
      defendersGoalSide: 2,
      onTarget: false,
    });
    expect(xg).toBeLessThan(0.1);
  });

  it("increases as distance to goal decreases", () => {
    const far = computeShotXg({ ...baseline, distanceMeters: 45 });
    const near = computeShotXg({ ...baseline, distanceMeters: 8 });
    expect(near).toBeGreaterThan(far);
  });

  it("increases as alignment improves", () => {
    const wide = computeShotXg({ ...baseline, alignment: 0.1 });
    const centered = computeShotXg({ ...baseline, alignment: 0.9 });
    expect(centered).toBeGreaterThan(wide);
  });

  it("increases with shot speed toward goal", () => {
    const slow = computeShotXg({ ...baseline, speedKph: 20 });
    const fast = computeShotXg({ ...baseline, speedKph: 120 });
    expect(fast).toBeGreaterThan(slow);
  });

  it("decreases as more defenders stand goal-side", () => {
    const unmarked = computeShotXg({ ...baseline, defendersGoalSide: 0 });
    const marked = computeShotXg({ ...baseline, defendersGoalSide: 3 });
    expect(marked).toBeLessThan(unmarked);
  });

  it("rewards shots that are on target", () => {
    const off = computeShotXg({ ...baseline, onTarget: false });
    const on = computeShotXg({ ...baseline, onTarget: true });
    expect(on).toBeGreaterThan(off);
  });

  it("never returns NaN even when inputs are NaN (degenerate native metadata)", () => {
    const xg = computeShotXg({
      distanceMeters: NaN,
      speedKph: NaN,
      alignment: NaN,
      defendersGoalSide: NaN,
      onTarget: true,
    });
    expect(Number.isFinite(xg)).toBe(true);
    expect(xg).toBeGreaterThanOrEqual(0);
    expect(xg).toBeLessThanOrEqual(1);
  });
});

describe("summarizeExpectedGoals", () => {
  it("sums xg and computes goals-minus-xg delta", () => {
    const summary = summarizeExpectedGoals([
      { xg: 0.8, result: "goal" },
      { xg: 0.2, result: "miss" },
      { xg: 0.5, result: "save" },
    ]);
    expect(summary.shots).toBe(3);
    expect(summary.goals).toBe(1);
    expect(summary.xg).toBeCloseTo(1.5, 5);
    expect(summary.xgDelta).toBeCloseTo(1 - 1.5, 5);
  });

  it("handles an empty shot list", () => {
    const summary = summarizeExpectedGoals([]);
    expect(summary).toEqual({ shots: 0, goals: 0, xg: 0, xgDelta: 0 });
  });
});
