import { describe, expect, it } from "vitest";
import type { ReplayModel } from "@rlrml/player";
import { deriveReplayStats } from "./replayStats";

describe("replay statistics", () => {
  it("derives event, boost and speed totals per player", () => {
    const playerFrame = (boostFraction: number, speed: number) => ({
      isPresent: true,
      position: { x: 0, y: 0, z: 0 },
      linearVelocity: { x: speed, y: 0, z: 0 },
      angularVelocity: null,
      rotation: null,
      forward: null,
      up: null,
      boostAmount: boostFraction * 255,
      boostFraction,
      boostActive: false,
      powerslideActive: false,
      jumpActive: false,
      doubleJumpActive: false,
      dodgeActive: false,
    });
    const replay = {
      players: [
        {
          id: "blue",
          name: "Blue",
          isTeamZero: true,
          frames: [playerFrame(1, 1000), playerFrame(0.5, 2000)],
        },
        {
          id: "orange",
          name: "Orange",
          isTeamZero: false,
          frames: [playerFrame(0.4, 500)],
        },
      ],
      timelineEvents: [
        { time: 1, kind: "goal", playerId: "blue" },
        { time: 1, kind: "shot", playerName: "Blue" },
        {
          time: 2,
          kind: "demo",
          playerId: "blue",
          secondaryPlayerId: "orange",
        },
      ],
      boostPads: [
        {
          size: "big",
          events: [{ available: false, playerId: "blue" }],
        },
      ],
    } as ReplayModel;

    const [blue, orange] = deriveReplayStats(replay);
    expect(blue).toMatchObject({
      goals: 1,
      shots: 1,
      demos: 1,
      boostPickups: 1,
      bigBoostPickups: 1,
      boostUsed: 50,
      maxSpeedKph: 72,
    });
    expect(orange.deaths).toBe(1);
  });
});
