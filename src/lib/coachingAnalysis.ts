import type { ReplayTimelineEvent } from "@rlrml/player";
import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";
import { isReplayTimeLive } from "./livePlay";
import type { RotationAnalysis, RotationRole } from "./rotationAnalysis";
import type {
  PossessionSegment,
  TacticalAnalysis,
  TacticalEvent,
} from "./tacticalAnalysis";
import type { FiftyEvent } from "./fiftyAnalysis";

export type CoachingSeverity = "positive" | "review" | "critical";

export interface ChallengeReview {
  id: string;
  time: number;
  playerId: string;
  playerName: string;
  team: 0 | 1;
  role: RotationRole | null;
  approach: string;
  result: "WON" | "LOST" | "NEUTRAL";
  speedKph: number;
  boost: number;
  confidence: number;
}

export interface RecoveryReview {
  id: string;
  time: number;
  playerId: string;
  playerName: string;
  team: 0 | 1;
  aerialSeconds: number;
  recoverySeconds: number;
  landingBoost: number;
  rating: "QUICK" | "STANDARD" | "SLOW";
}

export interface KickoffReview {
  id: string;
  time: number;
  bluePlayer: string | null;
  orangePlayer: string | null;
  blueBoostAfter: number | null;
  orangeBoostAfter: number | null;
  result: "BLUE WIN" | "ORANGE WIN" | "NEUTRAL";
  ballExitMeters: number;
}

export interface TeamPossessionReview {
  team: 0 | 1;
  possessions: number;
  controlledSeconds: number;
  averageSeconds: number;
  longestSeconds: number;
  quickTurnovers: number;
  offensivePressureSeconds: number;
  territorialPressureSeconds: number;
}

export interface TeamProductionReview {
  team: 0 | 1;
  shots: number;
  goals: number;
  saves: number;
  demos: number;
  conversionPercent: number;
  passes: number;
  centers: number;
  passingChains: number;
}

export interface GoalReview {
  id: string;
  time: number;
  scoringTeam: 0 | 1;
  scorer: string;
  leadIn: string;
  defensiveContext: string;
  severity: CoachingSeverity;
}

export interface PlayerCoachingSummary {
  playerId: string;
  playerName: string;
  team: 0 | 1;
  controlledSeconds: number;
  challenges: number;
  challengesWon: number;
  slowRecoveries: number;
  passes: number;
  averageBallDistanceMeters: number;
  averageTeammateDistanceMeters: number;
  behindBallPercent: number;
}

export interface CoachCallout {
  tone: CoachingSeverity;
  title: string;
  detail: string;
  time?: number;
}

export interface CoachingAnalysis {
  version: 2;
  challenges: ChallengeReview[];
  fifties: FiftyEvent[];
  recoveries: RecoveryReview[];
  kickoffs: KickoffReview[];
  possession: [TeamPossessionReview, TeamPossessionReview];
  production: [TeamProductionReview, TeamProductionReview];
  goals: GoalReview[];
  players: PlayerCoachingSummary[];
  strengths: CoachCallout[];
  priorities: CoachCallout[];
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

function trackSample(track: ReplayAnalysisTrack, time: number) {
  const base = sampleBase(track.samples, track.stride, time);
  return {
    time: track.samples[base] || 0,
    x: track.samples[base + 1] || 0,
    y: track.samples[base + 2] || 0,
    z: track.samples[base + 3] || 0,
    speed: track.samples[base + 4] || 0,
    boost: Math.max(0, Math.min(100, track.samples[base + 5] || 0)),
  };
}

function ballSample(dataset: ReplayAnalysisDataset, time: number) {
  const base = sampleBase(dataset.ball, dataset.ballStride, time);
  return {
    x: dataset.ball[base + 1] || 0,
    y: dataset.ball[base + 2] || 0,
    z: dataset.ball[base + 3] || 0,
    speed: dataset.ball[base + 4] || 0,
  };
}

function possessionAt(
  segments: PossessionSegment[],
  time: number,
): PossessionSegment | null {
  return (
    segments.find((segment) => time >= segment.start && time <= segment.end) ??
    null
  );
}

function roleAt(
  rotations: RotationAnalysis,
  playerId: string,
  time: number,
): RotationRole | null {
  return (
    rotations.segments.find(
      (segment) =>
        segment.playerId === playerId &&
        time >= segment.start &&
        time <= segment.end,
    )?.role ?? null
  );
}

function challengeReviews(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  rotations: RotationAnalysis,
): ChallengeReview[] {
  const tracks = new Map(dataset.players.map((track) => [track.id, track]));
  if (tactical.fifties.length) {
    return tactical.fifties.map((fifty) => {
      const track = tracks.get(fifty.playerId);
      const sample = track ? trackSample(track, fifty.time) : null;
      const speedKph = (sample?.speed ?? 0) * 0.036;
      const contact = tactical.contacts.find(
        (candidate) =>
          candidate.playerId === fifty.playerId &&
          Math.abs(candidate.time - fifty.time) <= 0.35,
      );
      return {
        id: fifty.id,
        time: fifty.time,
        playerId: fifty.playerId,
        playerName: fifty.playerName,
        team: fifty.team,
        role: roleAt(rotations, fifty.playerId, fifty.time),
        approach: contact?.dodgeContact
          ? "DODGE 50"
          : fifty.boost < 15
            ? "LOW-BOOST 50"
            : speedKph >= 72
              ? "FAST 50"
              : "CONTROLLED 50",
        result: fifty.result.toUpperCase() as ChallengeReview["result"],
        speedKph,
        boost: fifty.boost,
        confidence: fifty.confidence,
      };
    });
  }
  return tactical.events
    .filter((event) => event.kind === "challenge")
    .map((event) => {
      const track = tracks.get(event.playerId);
      if (!track) return null;
      const sample = trackSample(track, event.time);
      const nextControl = possessionAt(
        tactical.possessionSegments,
        event.time + 0.8,
      );
      const team = track.team === 1 ? 1 : 0;
      const result =
        nextControl?.team === team
          ? "WON"
          : nextControl?.team === (team === 0 ? 1 : 0)
            ? "LOST"
            : "NEUTRAL";
      const contact = tactical.contacts.find(
        (candidate) =>
          candidate.playerId === track.id &&
          Math.abs(candidate.time - event.time) <= 0.65,
      );
      const speedKph = sample.speed * 0.036;
      const approach = contact?.dodgeContact
        ? "DODGE CHALLENGE"
        : sample.boost < 15
          ? "LOW-BOOST CHALLENGE"
          : speedKph >= 72
            ? "FAST CHALLENGE"
            : "CONTROLLED CHALLENGE";
      return {
        id: event.id,
        time: event.time,
        playerId: track.id,
        playerName: track.name,
        team,
        role: roleAt(rotations, track.id, event.time),
        approach,
        result,
        speedKph,
        boost: sample.boost,
        confidence: event.confidence,
      } satisfies ChallengeReview;
    })
    .filter((item): item is ChallengeReview => item !== null);
}

function recoveryReviews(
  dataset: ReplayAnalysisDataset,
): RecoveryReview[] {
  const reviews: RecoveryReview[] = [];
  for (const track of dataset.players) {
    const { samples, stride } = track;
    let aerialStart = -1;
    let airborne = false;
    for (let base = 0; base < samples.length; base += stride) {
      const time = samples[base];
      if (!isReplayTimeLive(dataset, time)) {
        aerialStart = -1;
        airborne = false;
        continue;
      }
      const height = samples[base + 2] || 0;
      if (!airborne && height >= 300) {
        airborne = true;
        aerialStart = time;
        continue;
      }
      if (!airborne || height > 125) continue;
      const aerialSeconds = time - aerialStart;
      airborne = false;
      if (aerialSeconds < 0.35) continue;
      let recoveryEnd = time;
      const maxTime = time + 4;
      for (
        let recoveryBase = base;
        recoveryBase < samples.length;
        recoveryBase += stride
      ) {
        const recoveryTime = samples[recoveryBase];
        recoveryEnd = recoveryTime;
        if (
          recoveryTime >= maxTime ||
          ((samples[recoveryBase + 2] || 0) <= 150 &&
            (samples[recoveryBase + 4] || 0) >= 1100)
        ) {
          break;
        }
      }
      const recoverySeconds = Math.max(0, recoveryEnd - time);
      reviews.push({
        id: `recovery-${track.id}-${time.toFixed(2)}`,
        time,
        playerId: track.id,
        playerName: track.name,
        team: track.team === 1 ? 1 : 0,
        aerialSeconds,
        recoverySeconds,
        landingBoost: Math.max(0, Math.min(100, samples[base + 5] || 0)),
        rating:
          recoverySeconds <= 1.1
            ? "QUICK"
            : recoverySeconds <= 2
              ? "STANDARD"
              : "SLOW",
      });
    }
  }
  return reviews.sort((left, right) => left.time - right.time);
}

function closestPlayer(
  dataset: ReplayAnalysisDataset,
  team: 0 | 1,
  time: number,
): ReplayAnalysisTrack | null {
  const ball = ballSample(dataset, time);
  let nearest: ReplayAnalysisTrack | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const track of dataset.players) {
    if (track.team !== team) continue;
    const sample = trackSample(track, time);
    const distance = Math.hypot(sample.x - ball.x, sample.z - ball.z);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = track;
    }
  }
  return nearest;
}

function kickoffReviews(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
): KickoffReview[] {
  const starts = dataset.liveIntervals?.map((interval) => interval.start) ?? [0];
  return starts
    .filter((time) => {
      const ball = ballSample(dataset, time);
      return Math.hypot(ball.x, ball.z) <= 380;
    })
    .map((time, index) => {
      const contactTime = Math.min(dataset.duration, time + 1.2);
      const resultTime = Math.min(dataset.duration, time + 3);
      const blue = closestPlayer(dataset, 0, contactTime);
      const orange = closestPlayer(dataset, 1, contactTime);
      const exit = ballSample(dataset, resultTime);
      const blueDirection = tactical.attackDirection.blue;
      const progress = exit.z * blueDirection;
      const result =
        Math.abs(progress) < 650
          ? "NEUTRAL"
          : progress > 0
            ? "BLUE WIN"
            : "ORANGE WIN";
      return {
        id: `kickoff-${index}-${time.toFixed(2)}`,
        time,
        bluePlayer: blue?.name ?? null,
        orangePlayer: orange?.name ?? null,
        blueBoostAfter: blue ? trackSample(blue, resultTime).boost : null,
        orangeBoostAfter: orange ? trackSample(orange, resultTime).boost : null,
        result,
        ballExitMeters: Math.hypot(exit.x, exit.z) / 100,
      };
    });
}

function teamPossession(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  team: 0 | 1,
): TeamPossessionReview {
  const segments = tactical.possessionSegments.filter(
    (segment) => segment.team === team && segment.end > segment.start,
  );
  const durations = segments.map((segment) => segment.end - segment.start);
  let offensivePressureSeconds = 0;
  let territorialPressureSeconds = 0;
  const direction =
    team === 0
      ? tactical.attackDirection.blue
      : tactical.attackDirection.orange;
  for (const segment of segments) {
    for (let time = segment.start; time < segment.end; time += 0.5) {
      if (ballSample(dataset, time).z * direction >= 1700) {
        offensivePressureSeconds += Math.min(0.5, segment.end - time);
      }
    }
  }
  for (let time = 0; time <= dataset.duration; time += 0.5) {
    if (
      isReplayTimeLive(dataset, time) &&
      ballSample(dataset, time).z * direction >= 0
    ) {
      territorialPressureSeconds += 0.5;
    }
  }
  const controlledSeconds = durations.reduce((total, value) => total + value, 0);
  return {
    team,
    possessions: segments.length,
    controlledSeconds,
    averageSeconds: segments.length ? controlledSeconds / segments.length : 0,
    longestSeconds: durations.length ? Math.max(...durations) : 0,
    quickTurnovers: durations.filter((duration) => duration < 1.5).length,
    offensivePressureSeconds,
    territorialPressureSeconds,
  };
}

function teamProduction(
  timeline: ReplayTimelineEvent[],
  tactical: TacticalAnalysis,
  team: 0 | 1,
): TeamProductionReview {
  const belongsToTeam = (event: ReplayTimelineEvent) =>
    event.isTeamZero === (team === 0);
  const shots = timeline.filter(
    (event) => event.kind === "shot" && belongsToTeam(event),
  ).length;
  const goals = timeline.filter(
    (event) => event.kind === "goal" && belongsToTeam(event),
  ).length;
  const saves = timeline.filter(
    (event) => event.kind === "save" && belongsToTeam(event),
  ).length;
  const demos = timeline.filter(
    (event) => event.kind === "demo" && belongsToTeam(event),
  ).length;
  const passes = tactical.events.filter(
    (event) => event.kind === "pass" && event.team === team,
  );
  const centers = tactical.events.filter(
    (event) => event.kind === "center" && event.team === team,
  );
  let passingChains = 0;
  for (let index = 1; index < passes.length; index += 1) {
    if (passes[index].time - passes[index - 1].time <= 6) passingChains += 1;
  }
  return {
    team,
    shots,
    goals,
    saves,
    demos,
    conversionPercent: shots ? (goals / shots) * 100 : 0,
    passes: passes.length,
    centers: centers.length,
    passingChains,
  };
}

function recentTacticalEvent(
  events: TacticalEvent[],
  goal: ReplayTimelineEvent,
): TacticalEvent | null {
  let result: TacticalEvent | null = null;
  for (const event of events) {
    if (event.time > goal.time) break;
    if (goal.time - event.time <= 7) result = event;
  }
  return result;
}

function goalReviews(
  timeline: ReplayTimelineEvent[],
  tactical: TacticalAnalysis,
  rotations: RotationAnalysis,
): GoalReview[] {
  return timeline
    .filter((event) => event.kind === "goal")
    .map((goal, index) => {
      const scoringTeam = goal.isTeamZero ? 0 : 1;
      const defendingTeam = scoringTeam === 0 ? 1 : 0;
      const tacticalLead = recentTacticalEvent(tactical.events, goal);
      const rotationFinding = rotations.findings
        .filter(
          (finding) =>
            finding.team === defendingTeam &&
            finding.time <= goal.time &&
            goal.time - finding.time <= 8,
        )
        .at(-1);
      return {
        id: goal.id ?? `goal-review-${index}-${goal.time}`,
        time: goal.time,
        scoringTeam,
        scorer: goal.playerName ?? "Unknown scorer",
        leadIn: tacticalLead
          ? `${tacticalLead.label} · ${(goal.time - tacticalLead.time).toFixed(1)} s before`
          : "No reliable tactical lead-in detected",
        defensiveContext:
          rotationFinding?.detail ??
          "Review the six seconds before the goal for the first defensive breakdown.",
        severity: rotationFinding?.severity === "high" ? "critical" : "review",
      };
    });
}

function playerSummaries(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  challenges: ChallengeReview[],
  recoveries: RecoveryReview[],
): PlayerCoachingSummary[] {
  return dataset.players.map((track) => {
    const playerChallenges = challenges.filter(
      (challenge) => challenge.playerId === track.id,
    );
    let weightedBallDistance = 0;
    let weightedTeammateDistance = 0;
    let teammateWeight = 0;
    let behindBallSeconds = 0;
    let liveSeconds = 0;
    const direction =
      track.team === 1
        ? tactical.attackDirection.orange
        : tactical.attackDirection.blue;
    for (
      let base = 0;
      base < track.samples.length;
      base += track.stride
    ) {
      const time = track.samples[base];
      if (!isReplayTimeLive(dataset, time)) continue;
      const nextTime =
        base + track.stride < track.samples.length
          ? track.samples[base + track.stride]
          : time;
      const dt = Math.max(0, Math.min(0.5, nextTime - time));
      if (dt <= 0) continue;
      const playerX = track.samples[base + 1] || 0;
      const playerZ = track.samples[base + 3] || 0;
      const ball = ballSample(dataset, time);
      weightedBallDistance += Math.hypot(
        playerX - ball.x,
        playerZ - ball.z,
      ) * dt;
      const teammates = dataset.players.filter(
        (candidate) =>
          candidate.id !== track.id && candidate.team === track.team,
      );
      if (teammates.length) {
        const averageDistance =
          teammates.reduce((total, teammate) => {
            const sample = trackSample(teammate, time);
            return total + Math.hypot(playerX - sample.x, playerZ - sample.z);
          }, 0) / teammates.length;
        weightedTeammateDistance += averageDistance * dt;
        teammateWeight += dt;
      }
      if (playerZ * direction < ball.z * direction) {
        behindBallSeconds += dt;
      }
      liveSeconds += dt;
    }
    return {
      playerId: track.id,
      playerName: track.name,
      team: track.team === 1 ? 1 : 0,
      controlledSeconds: tactical.possessionSegments
        .filter((segment) => segment.playerId === track.id)
        .reduce(
          (total, segment) => total + Math.max(0, segment.end - segment.start),
          0,
        ),
      challenges: playerChallenges.length,
      challengesWon: playerChallenges.filter(
        (challenge) => challenge.result === "WON",
      ).length,
      slowRecoveries: recoveries.filter(
        (recovery) =>
          recovery.playerId === track.id && recovery.rating === "SLOW",
      ).length,
      passes: tactical.events.filter(
        (event) => event.kind === "pass" && event.playerId === track.id,
      ).length,
      averageBallDistanceMeters: liveSeconds
        ? weightedBallDistance / liveSeconds / 100
        : 0,
      averageTeammateDistanceMeters: teammateWeight
        ? weightedTeammateDistance / teammateWeight / 100
        : 0,
      behindBallPercent: liveSeconds
        ? (behindBallSeconds / liveSeconds) * 100
        : 0,
    };
  });
}

function coachCallouts(
  possession: [TeamPossessionReview, TeamPossessionReview],
  production: [TeamProductionReview, TeamProductionReview],
  challenges: ChallengeReview[],
  recoveries: RecoveryReview[],
  rotations: RotationAnalysis,
): { strengths: CoachCallout[]; priorities: CoachCallout[] } {
  const strengths: CoachCallout[] = [];
  const priorities: CoachCallout[] = [];
  for (const team of [0, 1] as const) {
    const teamName = team === 0 ? "BLUE" : "ORANGE";
    const teamChallenges = challenges.filter((item) => item.team === team);
    const wins = teamChallenges.filter((item) => item.result === "WON").length;
    if (teamChallenges.length >= 2 && wins / teamChallenges.length >= 0.55) {
      strengths.push({
        tone: "positive",
        title: `${teamName} CHALLENGE EDGE`,
        detail: `${wins}/${teamChallenges.length} detected challenges produced the next controlled touch.`,
      });
    }
    if (
      production[team].shots >= 3 &&
      production[team].conversionPercent >= 25
    ) {
      strengths.push({
        tone: "positive",
        title: `${teamName} SHOT CONVERSION`,
        detail: `${production[team].conversionPercent.toFixed(0)}% conversion from recorded shots.`,
      });
    }
    if (possession[team].quickTurnovers >= 3) {
      priorities.push({
        tone: "review",
        title: `${teamName} POSSESSION RETENTION`,
        detail: `${possession[team].quickTurnovers} controlled possessions ended in under 1.5 seconds.`,
      });
    }
    const slow = recoveries.filter(
      (item) => item.team === team && item.rating === "SLOW",
    );
    if (slow.length) {
      priorities.push({
        tone: "review",
        title: `${teamName} RECOVERY ROUTES`,
        detail: `${slow.length} aerial landings took more than 2.0 seconds to regain rotation speed.`,
        time: slow[0].time,
      });
    }
    const highFindings = rotations.findings.filter(
      (finding) => finding.team === team && finding.severity === "high",
    );
    if (highFindings.length) {
      priorities.push({
        tone: "critical",
        title: `${teamName} LAST-MAN DISCIPLINE`,
        detail: `${highFindings.length} high-risk rotation windows need VOD review.`,
        time: highFindings[0].time,
      });
    }
  }
  return {
    strengths: strengths.slice(0, 3),
    priorities: priorities.slice(0, 3),
  };
}

export function analyzeCoaching(
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  rotations: RotationAnalysis,
  timeline: ReplayTimelineEvent[],
): CoachingAnalysis {
  const challenges = challengeReviews(dataset, tactical, rotations);
  const recoveries = recoveryReviews(dataset);
  const kickoffs = kickoffReviews(dataset, tactical);
  const possession: [TeamPossessionReview, TeamPossessionReview] = [
    teamPossession(dataset, tactical, 0),
    teamPossession(dataset, tactical, 1),
  ];
  const production: [TeamProductionReview, TeamProductionReview] = [
    teamProduction(timeline, tactical, 0),
    teamProduction(timeline, tactical, 1),
  ];
  const goals = goalReviews(timeline, tactical, rotations);
  const players = playerSummaries(
    dataset,
    tactical,
    challenges,
    recoveries,
  );
  const { strengths, priorities } = coachCallouts(
    possession,
    production,
    challenges,
    recoveries,
    rotations,
  );
  return {
    version: 2,
    challenges,
    fifties: tactical.fifties,
    recoveries,
    kickoffs,
    possession,
    production,
    goals,
    players,
    strengths,
    priorities,
  };
}
