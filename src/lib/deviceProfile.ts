import type { LodLevel } from "./automaticLod";
import type { StadiumLodLevel } from "./stadiumLod";

const PROFILE_PREFIX = "replay-cast-device-profile-v1:";
const PROFILE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface CalibrationSample {
  fps: number;
  cpuMs: number | null;
  gpuMs: number | null;
  scale?: number;
}

export interface DeviceRenderProfile {
  version: 1;
  key: string;
  createdAt: number;
  sampleFps: number;
  sampleCpuMs: number | null;
  sampleGpuMs: number | null;
  dprCap: number;
  startingScale: number;
  lod: LodLevel;
  stadium: StadiumLodLevel;
  shadows: boolean;
}

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

export function deviceProfileKey(
  renderer: string,
  width: number,
  height: number,
  pixelRatio: number,
): string {
  const widthBucket = Math.max(1, Math.round(width / 320));
  const heightBucket = Math.max(1, Math.round(height / 180));
  return hash(
    `${renderer || "unknown"}|${widthBucket}x${heightBucket}|${pixelRatio.toFixed(
      2,
    )}`,
  );
}

function average(
  samples: CalibrationSample[],
  field: "fps" | "cpuMs" | "gpuMs" | "scale",
): number | null {
  const values = samples
    .map((sample) => sample[field])
    .filter((value): value is number => value !== null && Number.isFinite(value));
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function buildDeviceProfile(
  key: string,
  samples: CalibrationSample[],
  softwareRenderer: boolean,
  now = Date.now(),
): DeviceRenderProfile {
  const fps = average(samples, "fps") ?? 0;
  const cpuMs = average(samples, "cpuMs");
  const gpuMs = average(samples, "gpuMs");
  const framePressure = Math.max(cpuMs ?? 0, gpuMs ?? 0);
  const sampledScale = average(samples, "scale") ?? 0.5;

  let dprCap = 1;
  let lod: LodLevel = "high";
  let stadium: StadiumLodLevel = "full";
  let shadows = !softwareRenderer && fps >= 29 && framePressure < 18;

  if (softwareRenderer || fps < 18 || framePressure > 34) {
    dprCap = 0.5;
    lod = "low";
    stadium = "minimal";
    shadows = false;
  } else if (fps < 25 || framePressure > 27) {
    dprCap = 0.65;
    lod = "low";
    stadium = "reduced";
    shadows = false;
  } else if (fps < 29 || framePressure > 20) {
    dprCap = 0.82;
    lod = "medium";
    stadium = "reduced";
    shadows = false;
  }
  const startingScale = Math.min(
    dprCap,
    Math.max(
      0.3,
      fps >= 29 && framePressure < 20
        ? Math.max(0.65, sampledScale * 1.12)
        : fps >= 25
          ? Math.max(0.5, sampledScale)
          : sampledScale,
    ),
  );

  return {
    version: 1,
    key,
    createdAt: now,
    sampleFps: Math.round(fps * 10) / 10,
    sampleCpuMs: cpuMs === null ? null : Math.round(cpuMs * 10) / 10,
    sampleGpuMs: gpuMs === null ? null : Math.round(gpuMs * 10) / 10,
    dprCap,
    startingScale: Math.round(startingScale * 100) / 100,
    lod,
    stadium,
    shadows,
  };
}

export function loadDeviceProfile(
  key: string,
  now = Date.now(),
): DeviceRenderProfile | null {
  try {
    const profile = JSON.parse(
      localStorage.getItem(`${PROFILE_PREFIX}${key}`) ?? "null",
    ) as DeviceRenderProfile | null;
    if (
      !profile ||
      profile.version !== 1 ||
      profile.key !== key ||
      !Number.isFinite(profile.startingScale) ||
      now - profile.createdAt > PROFILE_MAX_AGE_MS
    ) {
      return null;
    }
    return profile;
  } catch {
    return null;
  }
}

export function saveDeviceProfile(profile: DeviceRenderProfile): void {
  try {
    localStorage.setItem(
      `${PROFILE_PREFIX}${profile.key}`,
      JSON.stringify(profile),
    );
  } catch {
    // Auto mode continues with its in-memory recommendation.
  }
}

export function clearDeviceProfile(key: string): void {
  try {
    localStorage.removeItem(`${PROFILE_PREFIX}${key}`);
  } catch {
    // Recalibration still starts for the current session.
  }
}
