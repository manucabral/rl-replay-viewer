import { describe, expect, it } from "vitest";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import { resolveReplayContacts } from "./contactAnalysis";

describe("native replay contacts", () => {
  it("attributes an exact team marker to the nearest teammate", () => {
    const dataset: ReplayAnalysisDataset = {
      duration: 1,
      ballStride: 5,
      ball: new Float32Array([0, 100, 100, 0, 0]),
      players: [
        {
          id: "near",
          name: "Near",
          team: 0,
          stride: 7,
          samples: new Float32Array([0, 130, 100, 0, 0, 50, 0]),
        },
        {
          id: "far",
          name: "Far",
          team: 0,
          stride: 7,
          samples: new Float32Array([0, 2000, 100, 0, 0, 50, 0]),
        },
        {
          id: "opponent",
          name: "Opponent",
          team: 1,
          stride: 7,
          samples: new Float32Array([0, 105, 100, 0, 0, 50, 0]),
        },
      ],
    };
    const [contact] = resolveReplayContacts(dataset, [
      {
        time: 0,
        frame: 12,
        team: 0,
        playerId: null,
        dodgeContact: true,
        contactGap: null,
      },
    ]);
    expect(contact.playerId).toBe("near");
    expect(contact.dodgeContact).toBe(true);
    expect(contact.confidence).toBeGreaterThan(0.9);
    expect(contact.source).toBe("native-team-marker");
    expect(contact.intensity).toBe("dodge");
  });
});
