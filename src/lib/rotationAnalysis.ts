import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";
import type { TacticalAnalysis } from "./tacticalAnalysis";
import { isReplayTimeLive } from "./livePlay";

export type RotationRole = "first" | "second" | "third";
export type RotationFormat = "duel" | "doubles" | "standard" | "large";
export type RotationFindingKind =
  | "no_last_man"
  | "crowding"
  | "rotation_cut"
  | "double_commit"
  | "two_ahead_of_ball"
  | "uncovered_challenge"
  | "boost_abandonment"
  | "ball_side_rotation"
  | "slow_aerial_recovery";

export interface RotationRoleSegment {
  playerId: string;
  playerName: string;
  team: 0 | 1;
  role: RotationRole;
  start: number;
  end: number;
}

export interface RotationFinding {
  id: string;
  time: number;
  team: 0 | 1;
  kind: RotationFindingKind;
  severity: "medium" | "high";
  playerIds: string[];
  label: string;
  detail: string;
}

export interface PlayerRotationSummary {
  playerId: string;
  playerName: string;
  team: 0 | 1;
  firstSeconds: number;
  secondSeconds: number;
  thirdSeconds: number;
  transitions: number;
}

export interface RotationAnalysis {
  version: 4;
  sampleInterval: number;
  teamSize: number;
  format: RotationFormat;
  segments: RotationRoleSegment[];
  findings: RotationFinding[];
  players: PlayerRotationSummary[];
}

export const EMPTY_ROTATION_ANALYSIS: RotationAnalysis = {
  version: 4,
  sampleInterval: 0.4,
  teamSize: 0,
  format: "standard",
  segments: [],
  findings: [],
  players: [],
};

interface Cursor {
  track: ReplayAnalysisTrack;
  base: number;
}

function moveCursor(cursor: Cursor, time: number): number {
  const { samples, stride } = cursor.track;
  while (
    cursor.base + stride < samples.length &&
    samples[cursor.base + stride] <= time
  ) {
    cursor.base += stride;
  }
  return cursor.base;
}

export function analyzeRotations(
  dataset: ReplayAnalysisDataset,
  attackDirection: { blue: 1 | -1; orange: 1 | -1 },
  tactical?: TacticalAnalysis,
): RotationAnalysis {
  const interval = 0.4;
  const cursors = dataset.players.map<Cursor>((track) => ({ track, base: 0 }));
  const open = new Map<string, RotationRoleSegment>();
  const segments: RotationRoleSegment[] = [];
  const findings: RotationFinding[] = [];
  const summaries = new Map<string, PlayerRotationSummary>(
    dataset.players.map((track) => [
      track.id,
      {
        playerId: track.id,
        playerName: track.name,
        team: track.team === 1 ? 1 : 0,
        firstSeconds: 0,
        secondSeconds: 0,
        thirdSeconds: 0,
        transitions: 0,
      },
    ]),
  );
  const lastFinding = new Map<string, number>();
  const conditionSince = new Map<string, number>();
  const triggeredConditions = new Set<string>();
  let ballBase = 0;
  const teamSize = Math.max(
    dataset.players.filter((player) => player.team === 0).length,
    dataset.players.filter((player) => player.team === 1).length,
  );
  const format: RotationFormat =
    teamSize <= 1
      ? "duel"
      : teamSize === 2
        ? "doubles"
        : teamSize === 3
          ? "standard"
          : "large";

  const pushFinding = (
    kind: RotationFindingKind,
    time: number,
    team: 0 | 1,
    players: Cursor[],
    label: string,
    detail: string,
    severity: "medium" | "high",
  ) => {
    const key = `${kind}-${team}`;
    const cooldown =
      kind === "slow_aerial_recovery"
        ? 12
        : kind === "double_commit" || kind === "uncovered_challenge"
          ? 18
          : kind === "crowding"
            ? 30
            : 35;
    const previous = lastFinding.get(key) ?? Number.NEGATIVE_INFINITY;
    if (time - previous < cooldown) return;
    lastFinding.set(key, time);
    findings.push({
      id: `rotation-${kind}-${team}-${time.toFixed(1)}`,
      time,
      team,
      kind,
      severity,
      playerIds: players.map((player) => player.track.id),
      label,
      detail,
    });
  };
  const sustained = (
    key: string,
    condition: boolean,
    time: number,
    minimumSeconds: number,
  ) => {
    if (!condition) {
      conditionSince.delete(key);
      triggeredConditions.delete(key);
      return false;
    }
    if (triggeredConditions.has(key)) return false;
    const since = conditionSince.get(key);
    if (since === undefined) {
      conditionSince.set(key, time);
      return false;
    }
    if (time - since < minimumSeconds) return false;
    triggeredConditions.add(key);
    return true;
  };

  for (let time = 0; time <= dataset.duration; time += interval) {
    if (!isReplayTimeLive(dataset, time)) {
      for (const [playerId, segment] of open) {
        segment.end = time;
        if (segment.end > segment.start) segments.push(segment);
        open.delete(playerId);
      }
      conditionSince.clear();
      continue;
    }
    while (
      ballBase + dataset.ballStride < dataset.ball.length &&
      dataset.ball[ballBase + dataset.ballStride] <= time
    ) {
      ballBase += dataset.ballStride;
    }
    const bx = dataset.ball[ballBase + 1] || 0;
    const bz = dataset.ball[ballBase + 3] || 0;
    const ballSpeed = dataset.ball[ballBase + 4] || 0;
    const staticKickoff =
      Math.hypot(bx, bz) < 260 && ballSpeed < 220;
    for (const team of [0, 1] as const) {
      const direction =
        team === 0 ? attackDirection.blue : attackDirection.orange;
      const positions = cursors
        .filter((cursor) => cursor.track.team === team)
        .map((cursor) => {
          const base = moveCursor(cursor, time);
          const x = cursor.track.samples[base + 1] || 0;
          const y = cursor.track.samples[base + 2] || 0;
          const z = cursor.track.samples[base + 3] || 0;
          const speed = cursor.track.samples[base + 4] || 0;
          const boost = cursor.track.samples[base + 5] || 0;
          const previousBase = Math.max(0, base - cursor.track.stride);
          const previousZ = cursor.track.samples[previousBase + 3] || z;
          const previousX = cursor.track.samples[previousBase + 1] || x;
          return {
            cursor,
            x,
            y,
            z,
            speed,
            boost,
            previousX,
            previousZ,
            ballDistance: Math.hypot(x - bx, z - bz),
            attackProgress: z * direction,
            deltaAttackProgress: (z - previousZ) * direction,
            lateralMovement: x - previousX,
          };
        })
        .sort((left, right) => left.ballDistance - right.ballDistance);
      if (!positions.length) continue;
      const roles = new Map<string, RotationRole>();
      roles.set(positions[0].cursor.track.id, "first");
      const remaining = positions.slice(1).sort(
        (left, right) => right.attackProgress - left.attackProgress,
      );
      if (remaining.length === 1) {
        // In Doubles the second player is also the last man. Calling this
        // player "third" makes 2v2 rotation advice fundamentally misleading.
        roles.set(remaining[0].cursor.track.id, "second");
      } else if (remaining.length >= 2) {
        roles.set(remaining[0].cursor.track.id, "second");
        for (const position of remaining.slice(1)) {
          roles.set(position.cursor.track.id, "third");
        }
      }

      for (const position of positions) {
        const role = roles.get(position.cursor.track.id) ?? "third";
        const previous = open.get(position.cursor.track.id);
        if (!previous || previous.role !== role) {
          if (previous) {
            previous.end = time;
            segments.push(previous);
            summaries.get(position.cursor.track.id)!.transitions += 1;
          }
          open.set(position.cursor.track.id, {
            playerId: position.cursor.track.id,
            playerName: position.cursor.track.name,
            team,
            role,
            start: time,
            end: time,
          });
        }
        const summary = summaries.get(position.cursor.track.id)!;
        if (role === "first") summary.firstSeconds += interval;
        else if (role === "second") summary.secondSeconds += interval;
        else summary.thirdSeconds += interval;
      }

      const ballProgress = bz * direction;
      const opponentHasControl =
        !tactical ||
        tactical.possessionSegments.some(
          (segment) =>
            segment.team === (team === 0 ? 1 : 0) &&
            segment.end - segment.start >= 0.6 &&
            time >= segment.start &&
            time <= segment.end,
        );
      if (staticKickoff) {
        for (const prefix of [
          "no-last",
          "crowding",
          "double",
          "ahead",
          "uncovered",
          "boost-abandon",
          "ball-side",
        ]) {
          conditionSince.delete(`${prefix}-${team}`);
        }
        continue;
      }
      const noLastMan =
        positions.length >= 2 &&
        positions.every(
          (position) => position.attackProgress > ballProgress + 320,
        ) &&
        opponentHasControl;
      if (sustained(`no-last-${team}`, noLastMan, time, 1.2)) {
        pushFinding(
          "no_last_man",
          time,
          team,
          positions.map((position) => position.cursor),
          "Review: no last defender",
          "The whole team was ahead of the ball while the opponent had confirmed control.",
          "high",
        );
      }
      if (positions.length >= 2) {
        let closestPair: [typeof positions[number], typeof positions[number]] | null =
          null;
        let closestDistance = Number.POSITIVE_INFINITY;
        for (let left = 0; left < positions.length; left += 1) {
          for (let right = left + 1; right < positions.length; right += 1) {
            const distance = Math.hypot(
              positions[left].x - positions[right].x,
              positions[left].z - positions[right].z,
            );
            if (distance < closestDistance) {
              closestDistance = distance;
              closestPair = [positions[left], positions[right]];
            }
          }
        }
        const isCrowded =
          closestPair &&
          closestDistance < 600 &&
          closestPair[0].ballDistance < 1250 &&
          closestPair[1].ballDistance < 1250;
        if (
          closestPair &&
          sustained(`crowding-${team}`, Boolean(isCrowded), time, 0.8)
        ) {
          pushFinding(
            "crowding",
            time,
            team,
            closestPair.map((position) => position.cursor),
            "Review: reduced spacing",
            `Two teammates were ${Math.round(closestDistance / 100) / 10} m apart near the ball.`,
            "medium",
          );
        }

        const committing = positions.filter(
          (position) => position.ballDistance < 700 && position.speed > 650,
        );
        if (
          committing.length >= 2 &&
          sustained(`double-${team}`, true, time, 0.4)
        ) {
          pushFinding(
            "double_commit",
            time,
            team,
            committing.slice(0, 2).map((position) => position.cursor),
            "Review: double commit",
            "Two teammates entered the same challenge radius with meaningful speed.",
            "high",
          );
        } else if (committing.length < 2) {
          sustained(`double-${team}`, false, time, 0.4);
        }

        const ahead = positions.filter(
          (position) => position.attackProgress > ballProgress + 250,
        );
        if (
          sustained(
            `ahead-${team}`,
            ahead.length >= 2 && opponentHasControl,
            time,
            0.8,
          )
        ) {
          pushFinding(
            "two_ahead_of_ball",
            time,
            team,
            ahead.map((position) => position.cursor),
            "Review: two players ahead of the ball",
            "Two or more teammates were beyond the ball while the opponent controlled play.",
            "high",
          );
        }

        const first = positions[0];
        const supportDistance = positions[1]?.ballDistance ?? 5000;
        if (
          sustained(
            `uncovered-${team}`,
            first.ballDistance < 520 &&
              first.speed > 700 &&
              supportDistance > 1900,
            time,
            0.4,
          )
        ) {
          pushFinding(
            "uncovered_challenge",
            time,
            team,
            [first.cursor],
            "Review: challenge without cover",
            `The first defender challenged with the nearest support ${(supportDistance / 100).toFixed(1)} m from the ball.`,
            "high",
          );
        }

        const rotatingBallSide = positions.filter(
          (position, index) =>
            index > 0 &&
            position.deltaAttackProgress < -80 &&
            Math.sign(position.x || 1) === Math.sign(bx || 1) &&
            Math.abs(position.x - bx) < 1100 &&
            position.ballDistance < 2400,
        );
        if (
          sustained(
            `ball-side-${team}`,
            rotatingBallSide.length > 0,
            time,
            1.0,
          )
        ) {
          pushFinding(
            "ball_side_rotation",
            time,
            team,
            rotatingBallSide.map((position) => position.cursor),
            "Review: ball-side rotation",
            "A supporting player rotated back through the ball lane instead of the far-side lane.",
            "medium",
          );
        }

        const bigPads = (dataset.boostPads ?? []).filter((pad) => pad.isBig);
        const abandoning = positions.filter((position, index) => {
          if (index === 0 || position.boost > 40 || !opponentHasControl) return false;
          return bigPads.some((pad) => {
            const currentDistance = Math.hypot(
              position.x - pad.position.x,
              position.z - pad.position.z,
            );
            const previousDistance = Math.hypot(
              position.previousX - pad.position.x,
              position.previousZ - pad.position.z,
            );
            return currentDistance < 850 && currentDistance + 40 < previousDistance;
          });
        });
        if (
          sustained(
            `boost-abandon-${team}`,
            abandoning.length > 0,
            time,
            0.8,
          )
        ) {
          pushFinding(
            "boost_abandonment",
            time,
            team,
            abandoning.map((position) => position.cursor),
            "Review: coverage left for boost",
            "A covering player moved toward a full boost while the opponent retained possession.",
            "high",
          );
        }
      }
    }
  }

  for (const track of dataset.players) {
    let landingTime: number | null = null;
    let wasAirborne = false;
    for (let base = 0; base < track.samples.length; base += track.stride) {
      const time = track.samples[base];
      const height = track.samples[base + 2] || 0;
      const speed = track.samples[base + 4] || 0;
      if (!isReplayTimeLive(dataset, time)) {
        landingTime = null;
        wasAirborne = false;
        continue;
      }
      if (height > 300) wasAirborne = true;
      if (wasAirborne && landingTime === null && height < 70) landingTime = time;
      if (landingTime !== null && speed >= 900) {
        const recoverySeconds = time - landingTime;
        if (recoverySeconds > 2) {
          pushFinding(
            "slow_aerial_recovery",
            landingTime,
            track.team === 1 ? 1 : 0,
            [{ track, base }],
            "Review: slow aerial recovery",
            `${track.name} needed ${recoverySeconds.toFixed(1)} s after landing to regain rotation speed.`,
            recoverySeconds >= 3 ? "high" : "medium",
          );
        }
        landingTime = null;
        wasAirborne = false;
      } else if (landingTime !== null && time - landingTime > 5) {
        landingTime = null;
        wasAirborne = false;
      }
    }
  }

  for (const segment of open.values()) {
    segment.end = dataset.duration;
    segments.push(segment);
  }
  segments.sort((left, right) => left.start - right.start);
  return {
    version: 4,
    sampleInterval: interval,
    teamSize,
    format,
    segments,
    findings,
    players: [...summaries.values()],
  };
}
