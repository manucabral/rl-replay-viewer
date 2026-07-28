import { describe, expect, it } from "vitest";
import {
  replayAudioDistanceGain,
  resolveNativeMechanicSounds,
  setReplayLoopState,
} from "./replayAudio";
import { vi } from "vitest";

describe("camera-aware replay audio", () => {
  it("prioritizes only the followed player in follow mode", () => {
    expect(replayAudioDistanceGain("follow", 900, true)).toBe(1);
    expect(replayAudioDistanceGain("follow", 900, false)).toBeLessThan(0.3);
  });

  it("attenuates sources as free and orbit cameras move away", () => {
    expect(replayAudioDistanceGain("free", 6000)).toBeLessThan(
      replayAudioDistanceGain("free", 500),
    );
    expect(replayAudioDistanceGain("orbit", 3000)).not.toBe(
      replayAudioDistanceGain("free", 3000),
    );
    expect(replayAudioDistanceGain("ballOrbit", 3000)).not.toBe(
      replayAudioDistanceGain("free", 3000),
    );
  });

  it("does not retrigger a continuous boost loop and rewinds on release", () => {
    let paused = true;
    const play = vi.fn(() => {
      paused = false;
      return Promise.resolve();
    });
    const pause = vi.fn(() => {
      paused = true;
    });
    const audio = {
      get paused() { return paused; },
      play,
      pause,
      currentTime: 0,
      volume: 0,
      playbackRate: 1,
    } as unknown as HTMLAudioElement;
    setReplayLoopState(audio, true, 0.2, 1);
    audio.currentTime = 0.8;
    setReplayLoopState(audio, true, 0.2, 1);
    expect(play).toHaveBeenCalledTimes(1);
    setReplayLoopState(audio, false, 0, 1);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(audio.currentTime).toBe(0);
    setReplayLoopState(audio, true, 0.2, 1);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("classifies jump, double jump, dodge and wavedash from native edges", () => {
    const state = {
      airborne: false,
      jump: false,
      doubleJump: false,
      dodge: false,
      pendingWavedashAt: -Infinity,
      hasJumpedThisAirtime: false,
    };
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: true, doubleJump: false, dodge: false, y: 45 },
        1,
      ),
    ).toEqual(["jump"]);
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: true, dodge: false, y: 180 },
        1.3,
      ),
    ).toEqual(["doubleJump"]);
    state.doubleJump = false;
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: true, dodge: true, y: 110 },
        1.6,
      ),
    ).toEqual(["dodge"]);
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: false, dodge: false, y: 45 },
        1.8,
      ),
    ).toEqual(["wavedash"]);
  });

  it("falls back to the plain jump sound when double-jump/dodge fires without a prior jump", () => {
    const state = {
      airborne: false,
      jump: false,
      doubleJump: false,
      dodge: false,
      pendingWavedashAt: -Infinity,
      hasJumpedThisAirtime: false,
    };
    // Launched into the air by a ball hit (no jump input), then the first
    // air input is a double jump: no confirmed first jump exists yet, so it
    // should downgrade to the plain jump sound rather than "doubleJump".
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: true, dodge: false, y: 200 },
        1,
      ),
    ).toEqual(["jump"]);
    // A second air input now correctly counts as the real double jump.
    state.doubleJump = false;
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: true, dodge: false, y: 220 },
        1.2,
      ),
    ).toEqual(["doubleJump"]);
  });

  it("ignores a stale double-jump flag that flickers after landing", () => {
    const state = {
      airborne: false,
      jump: false,
      doubleJump: false,
      dodge: false,
      pendingWavedashAt: -Infinity,
      hasJumpedThisAirtime: false,
    };
    // Normal single jump, lands cleanly.
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: true, doubleJump: false, dodge: false, y: 90 },
        1,
      ),
    ).toEqual(["jump"]);
    state.jump = false;
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: false, dodge: false, y: 10 },
        1.4,
      ),
    ).toEqual([]);
    // A stale doubleJump flag flickering on the ground, well after landing,
    // must not retroactively play the double-jump sound.
    expect(
      resolveNativeMechanicSounds(
        state,
        { jump: false, doubleJump: true, dodge: false, y: 10 },
        2,
      ),
    ).toEqual([]);
  });
});
