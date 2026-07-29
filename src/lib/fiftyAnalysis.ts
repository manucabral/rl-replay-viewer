import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";
import type { ReplayContact } from "./contactAnalysis";
import { isReplayTimeLive } from "./livePlay";

export type FiftyResult = "won" | "neutral" | "lost";
export type FiftyContext = "kickoff" | "ground" | "aerial" | "wall";
export type CompetitiveEvidence =
  | "native"
  | "physics-derived"
  | "heuristic";

export interface FiftyEvent {
  id: string;
  time: number;
  team: 0 | 1;
  playerId: string;
  playerName: string;
  opponentId: string | null;
  opponentName: string | null;
  result: FiftyResult;
  context: FiftyContext;
  lastMan: boolean;
  followUpSecured: boolean;
  dangerConceded: boolean;
  boost: number;
  opponentBoost: number | null;
  position: { x: number; z: number };
  evidence: CompetitiveEvidence;
  confidence: number;
}

export interface FiftyTeamSummary {
  team: 0 | 1;
  total: number;
  won: number;
  neutral: number;
  lost: number;
  openPlayTotal: number;
  openPlayWon: number;
  kickoffTotal: number;
  kickoffWon: number;
  followUps: number;
  dangerousLosses: number;
  winPercent: number;
}

interface TrackSample {
  x: number;
  y: number;
  z: number;
  speed: number;
  boost: number;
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

function trackSample(track: ReplayAnalysisTrack, time: number): TrackSample {
  const base = sampleBase(track.samples, track.stride, time);
  return {
    x: track.samples[base + 1] || 0,
    y: track.samples[base + 2] || 0,
    z: track.samples[base + 3] || 0,
    speed: Math.max(0, track.samples[base + 4] || 0),
    boost: Math.max(0, Math.min(100, track.samples[base + 5] || 0)),
  };
}

function ballSample(dataset: ReplayAnalysisDataset, time: number) {
  const base = sampleBase(dataset.ball, dataset.ballStride, time);
  return {
    x: dataset.ball[base + 1] || 0,
    y: dataset.ball[base + 2] || 0,
    z: dataset.ball[base + 3] || 0,
    speed: Math.max(0, dataset.ball[base + 4] || 0),
  };
}

function isKickoff(dataset: ReplayAnalysisDataset, time: number) {
  return (dataset.liveIntervals ?? [{ start: 0, end: dataset.duration }]).some(
    (interval) =>
      time >= interval.start &&
      time <= interval.start + 2.5 &&
      Math.hypot(
        ballSample(dataset, interval.start).x,
        ballSample(dataset, interval.start).z,
      ) <= 380,
  );
}

function contextAt(
  dataset: ReplayAnalysisDataset,
  time: number,
): FiftyContext {
  if (isKickoff(dataset, time)) return "kickoff";
  const ball = ballSample(dataset, time);
  if (ball.y >= 350) return "aerial";
  if (Math.abs(ball.x) >= 3650) return "wall";
  return "ground";
}

function isLastMan(
  dataset: ReplayAnalysisDataset,
  player: ReplayAnalysisTrack,
  time: number,
  direction: 1 | -1,
) {
  const ball = ballSample(dataset, time);
  for (const teammate of dataset.players) {
    if (teammate.id === player.id || teammate.team !== player.team) continue;
    const sample = trackSample(teammate, time);
    if ((sample.z - ball.z) * direction < -250) return false;
  }
  return true;
}

function nearestOpponent(
  dataset: ReplayAnalysisDataset,
  player: ReplayAnalysisTrack,
  time: number,
): { track: ReplayAnalysisTrack; sample: TrackSample } | null {
  const ball = ballSample(dataset, time);
  let best: { track: ReplayAnalysisTrack; sample: TrackSample } | null = null;
  let bestEta = Number.POSITIVE_INFINITY;
  for (const track of dataset.players) {
    if (track.team === player.team || !track.samples.length) continue;
    const sample = trackSample(track, time);
    const distance = Math.hypot(
      sample.x - ball.x,
      sample.y - ball.y,
      sample.z - ball.z,
    );
    if (distance > 650) continue;
    const eta = distance / Math.max(600, sample.speed);
    if (eta <= 0.35 && eta < bestEta) {
      best = { track, sample };
      bestEta = eta;
    }
  }
  return best;
}

function nextResolvedContact(
  contacts: ReplayContact[],
  after: number,
  before: number,
) {
  return contacts.find(
    (contact) =>
      contact.time > after + 0.02 &&
      contact.time <= before &&
      contact.playerId !== null,
  );
}

function classifyResult(
  dataset: ReplayAnalysisDataset,
  contacts: ReplayContact[],
  after: number,
  team: 0 | 1,
  direction: 1 | -1,
): {
  result: FiftyResult;
  followUpSecured: boolean;
  dangerConceded: boolean;
} {
  const followUp = nextResolvedContact(contacts, after, after + 1);
  let result: FiftyResult = "neutral";
  if (followUp?.team === team) result = "won";
  else if (followUp && followUp.team !== team) result = "lost";
  else {
    const start = ballSample(dataset, after);
    const end = ballSample(dataset, Math.min(dataset.duration, after + 1));
    const progress = (end.z - start.z) * direction;
    if (progress >= 800) result = "won";
    else if (progress <= -800) result = "lost";
  }
  const end = ballSample(dataset, Math.min(dataset.duration, after + 1));
  return {
    result,
    followUpSecured: followUp?.team === team,
    dangerConceded:
      result === "lost" && end.z * direction <= -2500 && end.speed >= 1000,
  };
}

/**
 * Detects actual contested-ball events from native touch markers first and
 * falls back to player/ball arrival time only when the opponent has no marker.
 * The worker calls this once; playback only reads the compact result.
 */
export function analyzeFifties(
  dataset: ReplayAnalysisDataset,
  contacts: ReplayContact[],
  attackDirection: { blue: 1 | -1; orange: 1 | -1 },
): FiftyEvent[] {
  const reliable = contacts.filter(
    (contact) =>
      contact.playerId !== null &&
      contact.playerName !== null &&
      contact.confidence >= 0.72 &&
      isReplayTimeLive(dataset, contact.time),
  );
  const players = new Map(dataset.players.map((track) => [track.id, track]));
  const consumed = new Set<string>();
  const events: FiftyEvent[] = [];
  let lastContestEnd = Number.NEGATIVE_INFINITY;

  for (let index = 0; index < reliable.length; index += 1) {
    const contact = reliable[index];
    if (consumed.has(contact.id) || !contact.playerId || !contact.playerName) {
      continue;
    }
    if (contact.time - lastContestEnd < 0.55) continue;
    const player = players.get(contact.playerId);
    if (!player) continue;
    const paired = reliable
      .slice(index + 1)
      .find(
        (candidate) =>
          !consumed.has(candidate.id) &&
          candidate.team !== contact.team &&
          candidate.time - contact.time <= 0.35,
      );
    const nearby = paired ? null : nearestOpponent(dataset, player, contact.time);
    if (!paired && !nearby) continue;

    const pairedOpponent = paired?.playerId
      ? players.get(paired.playerId)
      : null;
    const opponent = pairedOpponent ?? nearby?.track ?? null;
    const opponentSample = opponent
      ? trackSample(opponent, contact.time)
      : null;
    const endTime = paired ? paired.time : contact.time;
    const direction =
      contact.team === 0 ? attackDirection.blue : attackDirection.orange;
    const outcome = classifyResult(
      dataset,
      reliable,
      endTime,
      contact.team,
      direction,
    );
    const sample = trackSample(player, contact.time);
    events.push({
      id: `fifty-${contact.id}${paired ? `-${paired.id}` : ""}`,
      time: contact.time,
      team: contact.team,
      playerId: player.id,
      playerName: player.name,
      opponentId: opponent?.id ?? paired?.playerId ?? null,
      opponentName: opponent?.name ?? paired?.playerName ?? null,
      result: outcome.result,
      context: contextAt(dataset, contact.time),
      lastMan: isLastMan(dataset, player, contact.time, direction),
      followUpSecured: outcome.followUpSecured,
      dangerConceded: outcome.dangerConceded,
      boost: sample.boost,
      opponentBoost: opponentSample?.boost ?? null,
      position: contact.position,
      evidence: paired ? "native" : "physics-derived",
      confidence: paired
        ? Math.min(contact.confidence, paired.confidence)
        : Math.min(contact.confidence, 0.78),
    });
    if (opponent) {
      const opponentTeam: 0 | 1 = opponent.team === 1 ? 1 : 0;
      const opponentDirection =
        opponentTeam === 0 ? attackDirection.blue : attackDirection.orange;
      const opponentOutcome = classifyResult(
        dataset,
        reliable,
        endTime,
        opponentTeam,
        opponentDirection,
      );
      events.push({
        id: `fifty-${contact.id}${paired ? `-${paired.id}` : ""}-opponent`,
        time: contact.time,
        team: opponentTeam,
        playerId: opponent.id,
        playerName: opponent.name,
        opponentId: player.id,
        opponentName: player.name,
        result: opponentOutcome.result,
        context: contextAt(dataset, contact.time),
        lastMan: isLastMan(
          dataset,
          opponent,
          contact.time,
          opponentDirection,
        ),
        followUpSecured: opponentOutcome.followUpSecured,
        dangerConceded: opponentOutcome.dangerConceded,
        boost: opponentSample?.boost ?? 0,
        opponentBoost: sample.boost,
        position: contact.position,
        evidence: paired ? "native" : "physics-derived",
        confidence: paired
          ? Math.min(contact.confidence, paired.confidence)
          : Math.min(contact.confidence, 0.78),
      });
    }
    consumed.add(contact.id);
    if (paired) consumed.add(paired.id);
    lastContestEnd = endTime;
  }
  return events.sort((left, right) => left.time - right.time);
}

export function summarizeFifties(
  fifties: FiftyEvent[],
  team: 0 | 1,
): FiftyTeamSummary {
  const values = fifties.filter((fifty) => fifty.team === team);
  const openPlay = values.filter((fifty) => fifty.context !== "kickoff");
  const kickoff = values.filter((fifty) => fifty.context === "kickoff");
  const won = values.filter((fifty) => fifty.result === "won").length;
  return {
    team,
    total: values.length,
    won,
    neutral: values.filter((fifty) => fifty.result === "neutral").length,
    lost: values.filter((fifty) => fifty.result === "lost").length,
    openPlayTotal: openPlay.length,
    openPlayWon: openPlay.filter((fifty) => fifty.result === "won").length,
    kickoffTotal: kickoff.length,
    kickoffWon: kickoff.filter((fifty) => fifty.result === "won").length,
    followUps: values.filter((fifty) => fifty.followUpSecured).length,
    dangerousLosses: values.filter((fifty) => fifty.dangerConceded).length,
    winPercent: values.length ? (won / values.length) * 100 : 0,
  };
}
