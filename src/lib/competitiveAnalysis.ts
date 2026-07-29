import type {
  ReplayModel,
  ReplayTimelineEvent,
} from "@rlrml/player";
import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";
import type { CompetitiveEvidence, FiftyEvent } from "./fiftyAnalysis";
import type { TacticalAnalysis } from "./tacticalAnalysis";

export type ShotDangerLevel = "low" | "medium" | "high" | "open-net";
export type TouchOutcomeKind =
  | "control"
  | "pass"
  | "shot"
  | "clear"
  | "progress"
  | "turnover"
  | "neutral";

export interface ShotDanger {
  id: string;
  time: number;
  team: 0 | 1;
  playerId: string | null;
  playerName: string | null;
  level: ShotDangerLevel;
  score: number;
  speedKph: number;
  distanceMeters: number;
  defendersGoalSide: number;
  onTarget: boolean;
  result: "goal" | "save" | "miss" | "unknown";
  evidence: CompetitiveEvidence;
}

export interface TouchOutcome {
  id: string;
  time: number;
  team: 0 | 1;
  playerId: string;
  playerName: string;
  kind: TouchOutcomeKind;
  progressMeters: number;
  nextPlayerId: string | null;
  evidence: CompetitiveEvidence;
}

export interface FreePlayWindow {
  id: string;
  time: number;
  end: number;
  team: 0 | 1;
  playerId: string;
  playerName: string;
  availableSeconds: number;
  outcome: TouchOutcomeKind;
}

export interface DefensiveSequence {
  id: string;
  start: number;
  end: number;
  defendingTeam: 0 | 1;
  shots: number;
  saves: number;
  result: "goal-conceded" | "escaped" | "unresolved";
}

export interface DemoImpact {
  id: string;
  time: number;
  team: 0 | 1;
  playerId: string | null;
  victimId: string | null;
  consequence: "goal" | "shot" | "possession" | "none";
  consequenceTime: number | null;
}

export interface CompetitiveAnalysis {
  version: 1;
  fifties: FiftyEvent[];
  shotDanger: ShotDanger[];
  touchOutcomes: TouchOutcome[];
  freePlays: FreePlayWindow[];
  defensiveSequences: DefensiveSequence[];
  demoImpact: DemoImpact[];
}

function sampleBase(
  samples: Float32Array,
  stride: number,
  time: number,
) {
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

function playerSample(track: ReplayAnalysisTrack, time: number) {
  const base = sampleBase(track.samples, track.stride, time);
  return {
    x: track.samples[base + 1] || 0,
    y: track.samples[base + 2] || 0,
    z: track.samples[base + 3] || 0,
  };
}

function ballSample(dataset: ReplayAnalysisDataset, time: number) {
  const base = sampleBase(dataset.ball, dataset.ballStride, time);
  return {
    x: dataset.ball[base + 1] || 0,
    y: dataset.ball[base + 2] || 0,
    z: dataset.ball[base + 3] || 0,
  };
}

function timelineResult(
  timeline: ReplayTimelineEvent[],
  shot: ReplayTimelineEvent,
): ShotDanger["result"] {
  const team = shot.isTeamZero === false ? 1 : 0;
  const next = timeline.find(
    (event) =>
      event.time >= shot.time &&
      event.time <= shot.time + 4 &&
      (event.kind === "goal" || event.kind === "save"),
  );
  if (!next) return shot.shot?.projected_goal_line_crossing?.inside_goal_mouth
    ? "unknown"
    : "miss";
  if (next.kind === "goal" && (next.isTeamZero === false ? 1 : 0) === team) {
    return "goal";
  }
  return next.kind === "save" ? "save" : "unknown";
}

function shotDanger(
  dataset: ReplayAnalysisDataset,
  timeline: ReplayTimelineEvent[],
): ShotDanger[] {
  return timeline
    .filter((event) => event.kind === "shot")
    .map((event, index) => {
      const team: 0 | 1 = event.isTeamZero === false ? 1 : 0;
      const targetZ = team === 0 ? 5120 : -5120;
      let defendersGoalSide = 0;
      for (const player of dataset.players) {
        if (player.team === team) continue;
        const sample = playerSample(player, event.time);
        const ball = ballSample(dataset, event.time);
        if (
          Math.abs(sample.z - targetZ) < Math.abs(ball.z - targetZ) &&
          Math.abs(sample.x) < 1900
        ) {
          defendersGoalSide += 1;
        }
      }
      const metadata = event.shot;
      const distance =
        metadata?.distance_to_goal_line ??
        Math.abs(ballSample(dataset, event.time).z - targetZ);
      const speedTowardGoal =
        metadata?.ball_speed_toward_goal ?? metadata?.ball_speed ?? 0;
      const alignment = Math.max(
        0,
        Math.min(1, metadata?.ball_goal_alignment ?? 0),
      );
      const onTarget =
        metadata?.projected_goal_line_crossing?.inside_goal_mouth ??
        metadata?.projected_goal_target_hit != null;
      const openNet = defendersGoalSide === 0 && onTarget && distance < 3200;
      const score = Math.max(
        0,
        Math.min(
          100,
          (onTarget ? 26 : 4) +
            Math.min(24, (speedTowardGoal / 2300) * 24) +
            alignment * 18 +
            Math.max(0, 18 - distance / 220) +
            Math.max(0, 14 - defendersGoalSide * 7),
        ),
      );
      const level: ShotDangerLevel = openNet
        ? "open-net"
        : score >= 68
          ? "high"
          : score >= 42
            ? "medium"
            : "low";
      return {
        id: event.id ?? `shot-danger-${index}-${event.time.toFixed(2)}`,
        time: event.time,
        team,
        playerId: event.playerId ?? null,
        playerName: event.playerName ?? null,
        level,
        score,
        speedKph: (metadata?.ball_speed ?? 0) * 0.036,
        distanceMeters: distance / 100,
        defendersGoalSide,
        onTarget,
        result: timelineResult(timeline, event),
        evidence: metadata ? "native" : "physics-derived",
      };
    });
}

function touchOutcomes(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  timeline: ReplayTimelineEvent[],
): TouchOutcome[] {
  const contacts = tactical.contacts.filter(
    (contact) => contact.playerId && contact.playerName,
  );
  return contacts.map((contact, index) => {
    const next = contacts[index + 1];
    const direction =
      contact.team === 0
        ? tactical.attackDirection.blue
        : tactical.attackDirection.orange;
    const start = ballSample(dataset, contact.time);
    const end = ballSample(
      dataset,
      Math.min(dataset.duration, contact.time + 1),
    );
    const progress = ((end.z - start.z) * direction) / 100;
    const isShot = timeline.some(
      (event) =>
        event.kind === "shot" &&
        event.isTeamZero === (contact.team === 0) &&
        Math.abs(event.time - contact.time) <= 0.45,
    );
    let kind: TouchOutcomeKind;
    if (isShot) kind = "shot";
    else if (next && next.time - contact.time <= 2) {
      if (next.team !== contact.team) kind = "turnover";
      else if (next.playerId !== contact.playerId) kind = "pass";
      else kind = "control";
    } else if (
      start.z * direction < -1700 &&
      end.z * direction > start.z * direction + 900
    ) {
      kind = "clear";
    } else if (progress >= 8) kind = "progress";
    else kind = "neutral";
    return {
      id: `touch-outcome-${contact.id}`,
      time: contact.time,
      team: contact.team,
      playerId: contact.playerId!,
      playerName: contact.playerName!,
      kind,
      progressMeters: progress,
      nextPlayerId: next?.playerId ?? null,
      evidence: isShot ? "native" : "physics-derived",
    };
  });
}

function freePlayWindows(
  dataset: ReplayAnalysisDataset,
  outcomes: TouchOutcome[],
) {
  const players = new Map(dataset.players.map((player) => [player.id, player]));
  const windows: FreePlayWindow[] = [];
  for (const outcome of outcomes) {
    const player = players.get(outcome.playerId);
    if (!player) continue;
    const ball = ballSample(dataset, outcome.time);
    const hasPressure = dataset.players.some((opponent) => {
      if (opponent.team === player.team) return false;
      const sample = playerSample(opponent, outcome.time);
      return Math.hypot(
        sample.x - ball.x,
        sample.y - ball.y,
        sample.z - ball.z,
      ) <= 1200;
    });
    if (hasPressure) continue;
    let end = Math.min(dataset.duration, outcome.time + 3);
    for (let time = outcome.time + 0.1; time <= end; time += 0.1) {
      const currentBall = ballSample(dataset, time);
      const pressured = dataset.players.some((opponent) => {
        if (opponent.team === player.team) return false;
        const sample = playerSample(opponent, time);
        return Math.hypot(
          sample.x - currentBall.x,
          sample.y - currentBall.y,
          sample.z - currentBall.z,
        ) <= 650;
      });
      if (pressured) {
        end = time;
        break;
      }
    }
    const availableSeconds = end - outcome.time;
    if (availableSeconds < 0.6) continue;
    windows.push({
      id: `free-play-${outcome.id}`,
      time: outcome.time,
      end,
      team: outcome.team,
      playerId: outcome.playerId,
      playerName: outcome.playerName,
      availableSeconds,
      outcome: outcome.kind,
    });
  }
  return windows;
}

function defensiveSequences(
  timeline: ReplayTimelineEvent[],
): DefensiveSequence[] {
  const shots = timeline.filter((event) => event.kind === "shot");
  const sequences: DefensiveSequence[] = [];
  for (const shot of shots) {
    const attackingTeam: 0 | 1 = shot.isTeamZero === false ? 1 : 0;
    const existing = sequences.at(-1);
    if (
      existing &&
      existing.defendingTeam !== attackingTeam &&
      shot.time - existing.end <= 6
    ) {
      existing.end = shot.time;
      existing.shots += 1;
      continue;
    }
    const end = Math.min(
      shot.time + 6,
      timeline.find(
        (event) =>
          event.time >= shot.time &&
          event.time <= shot.time + 6 &&
          (event.kind === "goal" || event.kind === "save"),
      )?.time ?? shot.time + 3,
    );
    const range = timeline.filter(
      (event) => event.time >= shot.time && event.time <= end,
    );
    const goal = range.find(
      (event) =>
        event.kind === "goal" &&
        (event.isTeamZero === false ? 1 : 0) === attackingTeam,
    );
    const saves = range.filter(
      (event) =>
        event.kind === "save" &&
        (event.isTeamZero === false ? 1 : 0) !== attackingTeam,
    ).length;
    sequences.push({
      id: `defense-${shot.id ?? shot.time.toFixed(2)}`,
      start: shot.time,
      end,
      defendingTeam: attackingTeam === 0 ? 1 : 0,
      shots: 1,
      saves,
      result: goal ? "goal-conceded" : saves ? "escaped" : "unresolved",
    });
  }
  return sequences;
}

function demoImpact(
  timeline: ReplayTimelineEvent[],
  tactical: TacticalAnalysis,
): DemoImpact[] {
  return timeline
    .filter((event) => event.kind === "demo")
    .map((event, index) => {
      const team: 0 | 1 = event.isTeamZero === false ? 1 : 0;
      const consequence = timeline.find(
        (candidate) =>
          candidate.time > event.time &&
          candidate.time <= event.time + 5 &&
          candidate.isTeamZero === (team === 0) &&
          (candidate.kind === "goal" || candidate.kind === "shot"),
      );
      const possession = tactical.possessionSegments.find(
        (segment) =>
          segment.team === team &&
          segment.start > event.time &&
          segment.start <= event.time + 5,
      );
      return {
        id: event.id ?? `demo-impact-${index}-${event.time.toFixed(2)}`,
        time: event.time,
        team,
        playerId: event.playerId ?? null,
        victimId: event.secondaryPlayerId ?? null,
        consequence: consequence
          ? consequence.kind === "goal"
            ? "goal"
            : "shot"
          : possession
            ? "possession"
            : "none",
        consequenceTime: consequence?.time ?? possession?.start ?? null,
      };
    });
}

export function analyzeCompetitiveReplay(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  replay: Pick<ReplayModel, "timelineEvents">,
): CompetitiveAnalysis {
  const shots = shotDanger(dataset, replay.timelineEvents);
  const outcomes = touchOutcomes(dataset, tactical, replay.timelineEvents);
  return {
    version: 1,
    fifties: tactical.fifties,
    shotDanger: shots,
    touchOutcomes: outcomes,
    freePlays: freePlayWindows(dataset, outcomes),
    defensiveSequences: defensiveSequences(replay.timelineEvents),
    demoImpact: demoImpact(replay.timelineEvents, tactical),
  };
}
