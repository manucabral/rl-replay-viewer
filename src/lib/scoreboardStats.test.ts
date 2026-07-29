import { describe, expect, it } from "vitest";
import type { ReplayModel } from "@rlrml/player";
import { EMPTY_TACTICAL_ANALYSIS } from "./tacticalAnalysis";
import {
  buildScoreboardIndex,
  scoreboardPlayersAtTime,
} from "./scoreboardStats";

describe("scoreboard timeline", () => {
  it("does not expose events or fifties from the future", () => {
    const replay = {
      players: [
        { id: "blue", name: "Blue", isTeamZero: true },
        { id: "orange", name: "Orange", isTeamZero: false },
      ],
      timelineEvents: [
        { time: 2, kind: "shot", playerId: "blue", playerName: "Blue" },
        { time: 4, kind: "goal", playerId: "blue", playerName: "Blue" },
      ],
    } as ReplayModel;
    const tactical = {
      ...EMPTY_TACTICAL_ANALYSIS,
      contacts: [
        {
          id: "touch", time: 1, playerId: "blue", playerName: "Blue",
        },
      ],
      fifties: [
        {
          id: "fifty", time: 3, playerId: "blue", result: "won",
        },
      ],
    } as typeof EMPTY_TACTICAL_ANALYSIS;
    const index = buildScoreboardIndex(replay, tactical);
    expect(scoreboardPlayersAtTime(index, 2.5)[0]).toMatchObject({
      shots: 1,
      goals: 0,
      touches: 1,
      fiftiesWon: 0,
    });
    expect(scoreboardPlayersAtTime(index, 4)[0]).toMatchObject({
      shots: 1,
      goals: 1,
      fiftiesWon: 1,
    });
  });
});
