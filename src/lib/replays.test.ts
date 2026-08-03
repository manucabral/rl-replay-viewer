import { describe, expect, it } from "vitest";
import type { PlaybackFrame, ReplayTimelineEvent } from "@rlrml/player";
import {
  findFrameAtTime,
  formatBytes,
  formatDuration,
  getReplayClock,
  getScoreAtTime,
  isReplayFile,
  mergeReplayItems,
  progressPercent,
  replayItemFromFile,
} from "./replays";

function replayFile(name = "match.replay", size = 1_500_000, modified = 10) {
  return new File([new Uint8Array(size)], name, { lastModified: modified });
}

describe("replay file handling", () => {
  it("accepts non-empty .replay files and rejects other inputs", () => {
    expect(isReplayFile(replayFile())).toBe(true);
    expect(isReplayFile(replayFile("match.txt"))).toBe(false);
    expect(isReplayFile(replayFile("empty.replay", 0))).toBe(false);
  });

  it("merges duplicates and sorts newest first", () => {
    const old = replayItemFromFile(replayFile("old.replay", 10, 100));
    const newest = replayItemFromFile(replayFile("new.replay", 10, 300));
    old.title = "Mi análisis";
    expect(mergeReplayItems([old], [old, newest]).map((item) => item.name)).toEqual([
      "new.replay",
      "old.replay",
    ]);
    expect(
      mergeReplayItems(
        [old],
        [replayItemFromFile(replayFile("old.replay", 10, 100))],
      )[0].title,
    ).toBe("Mi análisis");
  });
});

describe("broadcast derivations", () => {
  const events: ReplayTimelineEvent[] = [
    { time: 20, kind: "goal", isTeamZero: true },
    { time: 30, kind: "shot", isTeamZero: false },
    { time: 40, kind: "goal", isTeamZero: false },
    { time: 60, kind: "goal", isTeamZero: true },
  ];

  it("counts only goals that have occurred", () => {
    expect(getScoreAtTime(events, 35)).toEqual([1, 0]);
    expect(getScoreAtTime(events, 60)).toEqual([2, 1]);
  });

  it("finds the most recent metadata frame", () => {
    const frames = [
      { time: 0, secondsRemaining: 300 },
      { time: 1, secondsRemaining: 299 },
      { time: 2, secondsRemaining: 298 },
    ] as PlaybackFrame[];
    expect(findFrameAtTime(frames, 1.6)?.secondsRemaining).toBe(299);
  });

  it("formats regulation and overtime clocks", () => {
    const replay = {
      frames: [
        { time: 0, secondsRemaining: 1 },
        { time: 1, secondsRemaining: 0 },
        { time: 4, secondsRemaining: 0 },
      ],
    } as never;
    expect(getReplayClock(replay, 0).label).toBe("0:01");
    expect(getReplayClock(replay, 4)).toEqual({ label: "+0:03", overtime: true });
  });
});

describe("formatters", () => {
  it("formats durations, bytes and progress", () => {
    expect(formatDuration(65.4)).toBe("1:05");
    expect(formatDuration(65.4, true)).toBe("1:05.4");
    expect(formatBytes(1024 * 1024)).toBe("1.00 MB");
    expect(progressPercent({ processedFrames: 25, totalFrames: 100 })).toBe(25);
    expect(progressPercent({ progress: 2 })).toBe(100);
  });
});
