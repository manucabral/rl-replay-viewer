import { describe, expect, it } from "vitest";
import {
  buildDeviceProfile,
  deviceProfileKey,
  loadDeviceProfile,
  saveDeviceProfile,
} from "./deviceProfile";

describe("device render profiles", () => {
  it("builds quality-first and performance-first recommendations", () => {
    const fast = buildDeviceProfile(
      "fast",
      [{ fps: 30, cpuMs: 9, gpuMs: 12 }],
      false,
      100,
    );
    expect(fast).toMatchObject({
      dprCap: 1,
      startingScale: 0.65,
      lod: "high",
      stadium: "full",
      shadows: true,
    });

    const slow = buildDeviceProfile(
      "slow",
      [{ fps: 16, cpuMs: 38, gpuMs: null }],
      true,
      100,
    );
    expect(slow).toMatchObject({
      dprCap: 0.5,
      startingScale: 0.5,
      lod: "low",
      stadium: "minimal",
      shadows: false,
    });
  });

  it("keys and persists profiles per device bucket", () => {
    const key = deviceProfileKey("GPU A", 1440, 900, 1);
    const profile = buildDeviceProfile(
      key,
      [{ fps: 27, cpuMs: 16, gpuMs: 18 }],
      false,
      1_000,
    );
    saveDeviceProfile(profile);
    expect(loadDeviceProfile(key, 2_000)?.key).toBe(key);
    expect(loadDeviceProfile(key, 40 * 24 * 60 * 60 * 1000)).toBeNull();
  });
});
