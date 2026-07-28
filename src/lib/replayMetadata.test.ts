import { describe, expect, it } from "vitest";
import type { RawReplayFramesData } from "@rlrml/player";
import { getReplayMetadata } from "./replayMetadata";
import type { ReplayListItem } from "../types";

const item = {
  id: "fixture",
  name: "fixture.replay",
  size: 1024,
  lastModified: new Date(2026, 6, 26, 17, 15).getTime(),
  source: { kind: "file", file: new File(["replay"], "fixture.replay") },
} satisfies ReplayListItem;

describe("replay metadata", () => {
  it("extracts a friendly title, map and match details", () => {
    const raw = {
      meta: {
        all_headers: [
          ["ReplayName", "golazo"],
          ["MapName", "NeoTokyo_Arcade_P"],
          ["TeamSize", 3],
          ["Date", "2026-07-26 17-15-42"],
          ["PlayerName", "Mirrorka"],
        ],
        game_type: { game_type: "Ranked" },
        season: { era: "FreeToPlay", number: 23 },
      },
    } as unknown as RawReplayFramesData;

    expect(getReplayMetadata(raw, item)).toMatchObject({
      title: "golazo",
      map: "NEO TOKYO",
      mode: "RANKED · 3V3",
      season: "S23",
      ownerPlayerName: "Mirrorka",
    });
  });

  it("falls back to the file name when optional headers are missing", () => {
    const raw = {
      meta: {
        all_headers: [],
        game_type: { game_type: "Unknown" },
        season: null,
      },
    } as unknown as RawReplayFramesData;

    expect(getReplayMetadata(raw, item)).toMatchObject({
      title: "fixture",
      map: "UNKNOWN MAP",
      mode: "MATCH",
      season: null,
      ownerPlayerName: null,
    });
  });
});
