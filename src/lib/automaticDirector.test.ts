import { describe, expect, it } from "vitest";
import {
  EMPTY_TACTICAL_ANALYSIS,
  type TacticalAnalysis,
} from "./tacticalAnalysis";
import { directorCueAtTime } from "./automaticDirector";

const tactical: TacticalAnalysis = {
  ...EMPTY_TACTICAL_ANALYSIS,
  events: [
    {
      id: "center",
      time: 10,
      kind: "center",
      team: 0,
      playerId: "blue",
      playerName: "Blue",
      label: "Centro",
      confidence: 0.8,
      position: { x: 1000, z: 3000 },
    },
    {
      id: "challenge",
      time: 22,
      kind: "challenge",
      team: 1,
      playerId: "orange",
      playerName: "Orange",
      label: "Desafío",
      confidence: 0.75,
      position: { x: 0, z: 0 },
    },
  ],
  plays: [
    {
      id: "play-center",
      start: 7,
      end: 14,
      team: 0,
      title: "Ataque por banda",
      summary: "Centro",
      eventIds: ["center"],
      playerIds: ["blue"],
      keyEventKind: "center",
      confidence: 0.8,
      position: { x: 1000, z: 3000 },
    },
    {
      id: "play-challenge",
      start: 20,
      end: 25,
      team: 1,
      title: "Disputa de posesión",
      summary: "Desafío",
      eventIds: ["challenge"],
      playerIds: ["orange"],
      keyEventKind: "challenge",
      confidence: 0.75,
      position: { x: 0, z: 0 },
    },
  ],
};

describe("automatic director", () => {
  it("follows the protagonist for a constructed attack", () => {
    expect(directorCueAtTime(tactical, 10)).toMatchObject({
      mode: "follow",
      playerId: "blue",
    });
  });

  it("uses a wide shot for challenges and between plays", () => {
    expect(directorCueAtTime(tactical, 22).mode).toBe("ballOrbit");
    expect(directorCueAtTime(tactical, 17).id).toBe("wide");
  });
});
