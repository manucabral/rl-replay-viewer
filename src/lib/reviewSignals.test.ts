import { describe, expect, it } from "vitest";
import { groupReviewSignals } from "./reviewSignals";

describe("groupReviewSignals", () => {
  it("collapses repeated rotation findings and ranks dangerous turnovers", () => {
    const groups = groupReviewSignals(
      [{ id: "t1", time: 20, team: 0, playerId: "p1", playerName: "One", valueBefore: .2, valueAfter: -.2, valueDrop: .4, lastMan: true, counterattack: true, reasons: ["large swing"] }],
      [
        { id: "r1", time: 5, team: 1, kind: "double_commit", severity: "medium", playerIds: ["p2"], label: "Double commit", detail: "First" },
        { id: "r2", time: 30, team: 1, kind: "double_commit", severity: "medium", playerIds: ["p3"], label: "Double commit", detail: "Second" },
      ],
    );
    expect(groups).toHaveLength(2);
    expect(groups[0].kind).toBe("COSTLY TURNOVER");
    expect(groups[1].occurrences).toHaveLength(2);
  });
});
