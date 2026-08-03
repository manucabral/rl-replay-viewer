import { describe, expect, it } from "vitest";
import { fitXgModel } from "./xgTraining";

describe("xG trainer", () => {
  it("learns a finite versioned logistic artifact", () => {
    const examples = Array.from({ length: 40 }, (_, index) => ({
      goal: index < 20,
      features: {
        distanceMeters: index < 20 ? 6 + index / 10 : 35 + index / 10,
        alignment: index < 20 ? 0.9 : 0.25,
        defendersGoalSide: index < 20 ? 0 : 2,
        speedKph: 80,
        onTarget: index < 20,
      },
    }));
    const model = fitXgModel(examples, examples.slice(0, 10), "test corpus");
    expect(model.sampleCount).toBe(40);
    expect(model.positiveCount).toBe(20);
    expect(model.weights.every(Number.isFinite)).toBe(true);
    expect(model.validation?.logLoss).toBeLessThan(0.2);
  });
});
