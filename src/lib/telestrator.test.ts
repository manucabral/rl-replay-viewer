import { describe, expect, it } from "vitest";
import { arrowHeadPoints } from "./telestrator";

describe("arrowHeadPoints", () => {
  it("places both wings behind the tip, symmetric across the shaft", () => {
    const start = { x: 0, y: 0.5 };
    const end = { x: 1, y: 0.5 };
    const [left, right] = arrowHeadPoints(start, end);
    // Shaft points +x; wings must fall behind the tip (smaller x) and
    // mirror each other across the shaft line (y = 0.5).
    expect(left.x).toBeLessThan(end.x);
    expect(right.x).toBeLessThan(end.x);
    expect(left.y - 0.5).toBeCloseTo(-(right.y - 0.5), 10);
  });

  it("rotates with the shaft direction", () => {
    const start = { x: 0.5, y: 0 };
    const end = { x: 0.5, y: 1 };
    const [left, right] = arrowHeadPoints(start, end);
    // Shaft points +y now; wings must fall behind the tip (smaller y).
    expect(left.y).toBeLessThan(end.y);
    expect(right.y).toBeLessThan(end.y);
  });
});
