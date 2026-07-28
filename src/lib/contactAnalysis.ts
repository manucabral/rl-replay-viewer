import type { RawReplayFramesData } from "@rlrml/player";
import type { ReplayAnalysisDataset, ReplayAnalysisTrack } from "./binaryMotion";

export interface NativeContactMarker {
  time: number;
  frame: number;
  team: 0 | 1;
  playerId: string | null;
  dodgeContact: boolean;
  contactGap: number | null;
}

export interface ReplayContact {
  id: string;
  time: number;
  frame: number;
  team: 0 | 1;
  playerId: string | null;
  playerName: string | null;
  position: { x: number; z: number };
  dodgeContact: boolean;
  contactGap: number | null;
  attributionDistance: number | null;
  confidence: number;
  impactSpeedDelta?: number;
  intensity?: "soft" | "medium" | "hard" | "dodge";
  source: "native-attributed" | "native-team-marker";
}

function ballSpeedAt(dataset: ReplayAnalysisDataset, time: number): number {
  const base = sampleBase(dataset.ball, dataset.ballStride, time);
  return dataset.ball[base + 4] || 0;
}

export function classifyContactIntensity(
  speedDelta: number,
  dodgeContact: boolean,
): ReplayContact["intensity"] {
  if (dodgeContact) return "dodge";
  if (speedDelta >= 900) return "hard";
  if (speedDelta >= 320) return "medium";
  return "soft";
}

function remoteId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (typeof value !== "object") return null;
  const [kind, id] = Object.entries(value)[0] ?? [];
  if (!kind) return null;
  return typeof id === "string" || typeof id === "number"
    ? `${kind}:${id}`
    : `${kind}:${JSON.stringify(id)}`;
}

export function nativeContactMarkers(
  raw: RawReplayFramesData,
  rawStartTime: number,
): NativeContactMarker[] {
  return (raw.touch_events ?? [])
    .map((touch) => ({
      time: Math.max(0, touch.time - rawStartTime),
      frame: touch.frame,
      team: touch.team_is_team_0 ? (0 as const) : (1 as const),
      playerId: remoteId(touch.player),
      dodgeContact: touch.dodge_contact,
      contactGap: touch.closest_approach_distance ?? null,
    }))
    .sort((left, right) => left.time - right.time);
}

function sampleBase(
  samples: Float32Array,
  stride: number,
  time: number,
): number {
  const count = samples.length / stride;
  if (count <= 1) return 0;
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (samples[middle * stride] <= time) low = middle;
    else high = middle - 1;
  }
  return low * stride;
}

function interpolatedPosition(
  samples: Float32Array,
  stride: number,
  time: number,
): { x: number; y: number; z: number } {
  const base = sampleBase(samples, stride, time);
  const nextBase = Math.min(base + stride, samples.length - stride);
  const start = samples[base] || 0;
  const end = samples[nextBase] || start;
  const alpha =
    nextBase === base || end <= start
      ? 0
      : Math.max(0, Math.min(1, (time - start) / (end - start)));
  return {
    x: samples[base + 1] + (samples[nextBase + 1] - samples[base + 1]) * alpha,
    y: samples[base + 2] + (samples[nextBase + 2] - samples[base + 2]) * alpha,
    z: samples[base + 3] + (samples[nextBase + 3] - samples[base + 3]) * alpha,
  };
}

function distanceToBall(
  track: ReplayAnalysisTrack,
  time: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const player = interpolatedPosition(track.samples, track.stride, time);
  return Math.hypot(
    player.x - bx,
    player.y - by,
    player.z - bz,
  );
}

export function resolveReplayContacts(
  dataset: ReplayAnalysisDataset,
  markers: NativeContactMarker[],
): ReplayContact[] {
  const playersById = new Map(
    dataset.players.map((player) => [player.id, player]),
  );
  return markers.map((marker, index) => {
    const ball = interpolatedPosition(
      dataset.ball,
      dataset.ballStride,
      marker.time,
    );
    const bx = ball.x;
    const by = ball.y;
    const bz = ball.z;
    let player =
      (marker.playerId && playersById.get(marker.playerId)) || null;
    let attributionDistance: number | null = null;
    if (!player) {
      let nearestDistance = Number.POSITIVE_INFINITY;
      for (const candidate of dataset.players) {
        if (candidate.team !== marker.team || !candidate.samples.length) continue;
        const distance = distanceToBall(
          candidate,
          marker.time,
          bx,
          by,
          bz,
        );
        if (distance < nearestDistance) {
          nearestDistance = distance;
          player = candidate;
        }
      }
      attributionDistance = Number.isFinite(nearestDistance)
        ? nearestDistance
        : null;
      if (nearestDistance > 650) player = null;
    } else {
      attributionDistance = distanceToBall(
        player,
        marker.time,
        bx,
        by,
        bz,
      );
    }
    const exactAttribution = marker.playerId !== null && player !== null;
    const confidence = exactAttribution
      ? 1
      : attributionDistance === null
        ? 0.45
        : attributionDistance <= 190
          ? 0.96
          : attributionDistance <= 280
            ? 0.86
            : attributionDistance <= 420
              ? 0.72
          : 0.56;
    const impactSpeedDelta = Math.abs(
      ballSpeedAt(dataset, marker.time + 0.08) -
        ballSpeedAt(dataset, Math.max(0, marker.time - 0.08)),
    );
    return {
      id: `contact-${marker.frame}-${index}`,
      time: marker.time,
      frame: marker.frame,
      team: marker.team,
      playerId: player?.id ?? null,
      playerName: player?.name ?? null,
      position: { x: bx, z: bz },
      dodgeContact: marker.dodgeContact,
      contactGap: marker.contactGap,
      attributionDistance,
      confidence,
      impactSpeedDelta,
      intensity: classifyContactIntensity(
        impactSpeedDelta,
        marker.dodgeContact,
      ),
      source: exactAttribution
        ? "native-attributed"
        : "native-team-marker",
    };
  });
}
