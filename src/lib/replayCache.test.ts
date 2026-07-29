import { describe, expect, it } from "vitest";
import { replayCacheKey } from "./replayCache";

describe("replay cache", () => {
  it("versions stable replay identities", () => {
    expect(replayCacheKey("match.replay:1024:42")).toBe(
      "16:match.replay:1024:42",
    );
  });
});
