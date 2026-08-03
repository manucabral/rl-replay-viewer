import { afterEach, describe, expect, it, vi } from "vitest";
import { withTimeout } from "./asyncTimeout";

describe("withTimeout", () => {
  afterEach(() => vi.useRealTimers());

  it("returns a completed operation", async () => {
    await expect(withTimeout(Promise.resolve("ready"), 100, "Player")).resolves.toBe(
      "ready",
    );
  });

  it("rejects an operation that exceeds its deadline", async () => {
    vi.useFakeTimers();
    const guarded = withTimeout(new Promise<void>(() => {}), 500, "Player");
    const rejection = expect(guarded).rejects.toThrow(
      "Player timed out after 0.5s",
    );
    await vi.advanceTimersByTimeAsync(500);
    await rejection;
  });

  it("reports cancellation without waiting for the deadline", async () => {
    const controller = new AbortController();
    const guarded = withTimeout(
      new Promise<void>(() => {}),
      10_000,
      "Player",
      controller.signal,
    );
    controller.abort();
    await expect(guarded).rejects.toMatchObject({ name: "AbortError" });
  });
});
