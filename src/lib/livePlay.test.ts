import { describe, expect, it } from "vitest";
import type { ReplayModel } from "@rlrml/player";
import {
  chooseReplayOwnerPlayerId,
  deriveLivePlayIntervals,
  isReplayTimeLive,
  liveDuration,
} from "./livePlay";

function replayWithFrames(
  frames: Array<{ time: number; gameState: number; kickoffCountdown: number }>,
  duration: number,
): ReplayModel {
  return { frames, duration } as unknown as ReplayModel;
}

describe("live play intervals", () => {
  it("excludes kickoff countdowns, goal pauses and post-match frames", () => {
    const replay = replayWithFrames([
      { time: 0, gameState: 2, kickoffCountdown: 3 },
      { time: 1, gameState: 2, kickoffCountdown: 2 },
      { time: 2, gameState: 2, kickoffCountdown: 1 },
      { time: 3, gameState: 2, kickoffCountdown: 0 },
      { time: 6, gameState: 2, kickoffCountdown: 0 },
      { time: 7, gameState: 3, kickoffCountdown: 0 },
      { time: 9, gameState: 2, kickoffCountdown: 2 },
      { time: 10, gameState: 2, kickoffCountdown: 0 },
      { time: 14, gameState: 2, kickoffCountdown: 0 },
      { time: 15, gameState: 4, kickoffCountdown: 0 },
    ], 16);

    const intervals = deriveLivePlayIntervals(replay);
    expect(intervals).toEqual([
      { start: 3, end: 7 },
      { start: 10, end: 15 },
    ]);
    expect(liveDuration(intervals)).toBe(9);
    expect(isReplayTimeLive({ liveIntervals: intervals }, 4)).toBe(true);
    expect(isReplayTimeLive({ liveIntervals: intervals }, 8)).toBe(false);
  });

  it("falls back to the full duration when no state can be inferred", () => {
    expect(deriveLivePlayIntervals(replayWithFrames([], 12))).toEqual([
      { start: 0, end: 12 },
    ]);
  });

  it("chooses the replay owner only when present at the initial kickoff", () => {
    const dataset = {
      duration: 30,
      liveIntervals: [{ start: 4, end: 30 }],
      ballStride: 5 as const,
      ball: new Float32Array(),
      players: [
        {
          id: "blue",
          name: "Blue",
          team: 0,
          stride: 7 as const,
          samples: new Float32Array([
            0, 0, 0, 0, 0, 0, 0,
            30, 0, 0, 0, 0, 0, 0,
          ]),
        },
        {
          id: "orange",
          name: "Orange",
          team: 1,
          stride: 7 as const,
          samples: new Float32Array([
            0, 0, 0, 0, 0, 0, 0,
            30, 0, 0, 0, 0, 0, 0,
          ]),
        },
        {
          id: "late-sub",
          name: "Late sub",
          team: 1,
          stride: 7 as const,
          samples: new Float32Array([
            12, 0, 0, 0, 0, 0, 0,
            30, 0, 0, 0, 0, 0, 0,
          ]),
        },
      ],
    };

    expect(chooseReplayOwnerPlayerId(dataset, "Orange")).toBe("orange");
    expect(chooseReplayOwnerPlayerId(dataset, "Late sub")).toBe("blue");
    expect(chooseReplayOwnerPlayerId(dataset, null)).toBe("blue");
  });
});
