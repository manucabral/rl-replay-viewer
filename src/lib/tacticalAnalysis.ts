import type {
  ReplayAnalysisDataset,
  ReplayAnalysisTrack,
} from "./binaryMotion";
import type { ReplayContact } from "./contactAnalysis";
import {
  analyzeFifties,
  summarizeFifties,
  type FiftyEvent,
  type FiftyTeamSummary,
} from "./fiftyAnalysis";
import { isReplayTimeLive } from "./livePlay";

export type TacticalEventKind =
  | "turnover"
  | "pass"
  | "challenge"
  | "center"
  | "double_commit";

export type AnalysisEvidence =
  | "native"
  | "derived"
  | "review_candidate";

export interface TacticalEvent {
  id: string;
  time: number;
  kind: TacticalEventKind;
  team: 0 | 1;
  playerId: string;
  playerName: string;
  secondaryPlayerId?: string;
  secondaryPlayerName?: string;
  label: string;
  confidence: number;
  evidence?: AnalysisEvidence;
  evidenceDetail?: string;
  position: { x: number; z: number };
}

export interface PossessionSegment {
  start: number;
  end: number;
  team: 0 | 1 | null;
  playerId?: string;
}

export interface TacticalPlay {
  id: string;
  start: number;
  end: number;
  team: 0 | 1;
  title: string;
  summary: string;
  eventIds: string[];
  playerIds: string[];
  keyEventKind: TacticalEventKind;
  confidence: number;
  position: { x: number; z: number };
}

export interface TacticalHeatmaps {
  columns: number;
  rows: number;
  blue: number[];
  orange: number[];
  ball: number[];
  pressure: number[];
  players: Record<string, number[]>;
  maxima: {
    blue: number;
    orange: number;
    ball: number;
    pressure: number;
    players: Record<string, number>;
  };
}

export interface TacticalAnalysis {
  version: 5;
  events: TacticalEvent[];
  contacts: ReplayContact[];
  fifties: FiftyEvent[];
  fiftySummary: [FiftyTeamSummary, FiftyTeamSummary];
  plays: TacticalPlay[];
  possessionSegments: PossessionSegment[];
  possession: {
    blueSeconds: number;
    orangeSeconds: number;
    neutralSeconds: number;
    liveSeconds: number;
    bluePercent: number;
    orangePercent: number;
    neutralPercent: number;
    controlCoveragePercent: number;
  };
  attackDirection: { blue: 1 | -1; orange: 1 | -1 };
  heatmaps: TacticalHeatmaps;
}

const FIELD_HALF_WIDTH = 4096;
const FIELD_HALF_LENGTH = 5120;
const GRID_COLUMNS = 26;
const GRID_ROWS = 34;
const POSSESSION_DISTANCE = 480;
const POSSESSION_CONFIRM_SECONDS = 0.3;

export const EMPTY_TACTICAL_ANALYSIS: TacticalAnalysis = {
  version: 5,
  events: [],
  contacts: [],
  fifties: [],
  fiftySummary: [summarizeFifties([], 0), summarizeFifties([], 1)],
  plays: [],
  possessionSegments: [],
  possession: {
    blueSeconds: 0,
    orangeSeconds: 0,
    neutralSeconds: 0,
    liveSeconds: 0,
    bluePercent: 0,
    orangePercent: 0,
    neutralPercent: 100,
    controlCoveragePercent: 0,
  },
  attackDirection: { blue: 1, orange: -1 },
  heatmaps: {
    columns: GRID_COLUMNS,
    rows: GRID_ROWS,
    blue: new Array<number>(GRID_COLUMNS * GRID_ROWS).fill(0),
    orange: new Array<number>(GRID_COLUMNS * GRID_ROWS).fill(0),
    ball: new Array<number>(GRID_COLUMNS * GRID_ROWS).fill(0),
    pressure: new Array<number>(GRID_COLUMNS * GRID_ROWS).fill(0),
    players: {},
    maxima: { blue: 0, orange: 0, ball: 0, pressure: 0, players: {} },
  },
};

interface TrackCursor {
  track: ReplayAnalysisTrack;
  base: number;
}

function gridCell(x: number, z: number): number {
  const column = Math.max(
    0,
    Math.min(
      GRID_COLUMNS - 1,
      Math.floor(
        ((x + FIELD_HALF_WIDTH) / (FIELD_HALF_WIDTH * 2)) * GRID_COLUMNS,
      ),
    ),
  );
  const row = Math.max(
    0,
    Math.min(
      GRID_ROWS - 1,
      Math.floor(
        ((z + FIELD_HALF_LENGTH) / (FIELD_HALF_LENGTH * 2)) * GRID_ROWS,
      ),
    ),
  );
  return row * GRID_COLUMNS + column;
}

function moveCursor(cursor: TrackCursor, time: number): number {
  const { samples, stride } = cursor.track;
  while (
    cursor.base + stride < samples.length &&
    samples[cursor.base + stride] <= time
  ) {
    cursor.base += stride;
  }
  return cursor.base;
}

function initialTeamZ(tracks: ReplayAnalysisTrack[], team: number): number {
  let total = 0;
  let count = 0;
  for (const track of tracks) {
    if (track.team !== team || !track.samples.length) continue;
    total += track.samples[3];
    count += 1;
  }
  return count ? total / count : team === 0 ? -1 : 1;
}

function maximum(values: number[]): number {
  let result = 0;
  for (const value of values) result = Math.max(result, value);
  return result;
}

const PLAY_KIND_PRIORITY: Record<TacticalEventKind, number> = {
  center: 5,
  turnover: 4,
  pass: 3,
  challenge: 2,
  double_commit: 1,
};

const PLAY_TITLES: Record<TacticalEventKind, string> = {
  center: "Wide attack",
  turnover: "Change of possession",
  pass: "Ball circulation",
  challenge: "Possession challenge",
  double_commit: "Double commit",
};

function groupTacticalPlays(
  events: TacticalEvent[],
  duration: number,
): TacticalPlay[] {
  if (!events.length) return [];
  const groups: TacticalEvent[][] = [];
  let group: TacticalEvent[] = [];
  for (const event of events) {
    const previous = group[group.length - 1];
    if (
      previous &&
      (event.time - previous.time > 9 ||
        (event.team !== previous.team && event.kind !== "challenge"))
    ) {
      groups.push(group);
      group = [];
    }
    group.push(event);
  }
  if (group.length) groups.push(group);

  return groups.map((items, index) => {
    let keyEvent = items[0];
    const players = new Set<string>();
    let confidence = 0;
    for (const event of items) {
      if (
        PLAY_KIND_PRIORITY[event.kind] >
        PLAY_KIND_PRIORITY[keyEvent.kind]
      ) {
        keyEvent = event;
      }
      players.add(event.playerId);
      if (event.secondaryPlayerId) players.add(event.secondaryPlayerId);
      confidence += event.confidence;
    }
    const start = Math.max(0, items[0].time - 3.5);
    const end = Math.min(
      duration,
      Math.max(items[items.length - 1].time + 3, start + 5),
    );
    return {
      id: `play-${index}-${items[0].id}`,
      start,
      end,
      team: keyEvent.team,
      title: PLAY_TITLES[keyEvent.kind],
      summary:
        items.length === 1
          ? keyEvent.label
          : `${items.length} actions · ${keyEvent.label}`,
      eventIds: items.map((event) => event.id),
      playerIds: [...players],
      keyEventKind: keyEvent.kind,
      confidence: confidence / items.length,
      position: keyEvent.position,
    };
  });
}

/**
 * Worker-oriented tactical pass. It walks the compact analysis tracks once,
 * using cursors and fixed heatmap grids instead of allocating per sample.
 */
export function analyzeReplayTactics(
  dataset: ReplayAnalysisDataset,
  contacts: ReplayContact[] = [],
): TacticalAnalysis {
  const cells = GRID_COLUMNS * GRID_ROWS;
  const blue = new Array<number>(cells).fill(0);
  const orange = new Array<number>(cells).fill(0);
  const ball = new Array<number>(cells).fill(0);
  const pressure = new Array<number>(cells).fill(0);
  const playerGrids = new Map<string, number[]>(
    dataset.players.map((track) => [
      track.id,
      new Array<number>(cells).fill(0),
    ]),
  );
  const events: TacticalEvent[] = [];
  const cursors = dataset.players.map<TrackCursor>((track) => ({
    track,
    base: 0,
  }));
  const initialBlueZ = initialTeamZ(dataset.players, 0);
  const initialOrangeZ = initialTeamZ(dataset.players, 1);
  const blueDirection: 1 | -1 =
    initialBlueZ <= initialOrangeZ ? 1 : -1;
  const directions: Record<number, 1 | -1> = {
    0: blueDirection,
    1: blueDirection === 1 ? -1 : 1,
  };

  let possessionOwner: TrackCursor | null = null;
  let candidateOwner: TrackCursor | null = null;
  let candidateSince = 0;
  let lastPossessionChange = Number.NEGATIVE_INFINITY;
  let possessionSince = 0;
  let lastChallenge = Number.NEGATIVE_INFINITY;
  let lastDoubleCommit = Number.NEGATIVE_INFINITY;
  const wideEntry = new Map<number, { time: number; owner: TrackCursor }>();
  const possessionSeconds = [0, 0];
  let neutralSeconds = 0;
  let previousTime = 0;
  let currentBallX = 0;
  let currentBallZ = 0;
  let openPossessionSegment: PossessionSegment | null = null;
  const possessionSegments: PossessionSegment[] = [];
  const lastEventByKind = new Map<TacticalEventKind, number>();
  const eventCooldown: Record<TacticalEventKind, number> = {
    turnover: 5,
    pass: 6,
    challenge: 10,
    center: 8,
    double_commit: 15,
  };

  const pushEvent = (
    kind: TacticalEventKind,
    time: number,
    primary: TrackCursor,
    label: string,
    confidence: number,
    secondary?: TrackCursor,
    evidence: AnalysisEvidence = "review_candidate",
    evidenceDetail = "Positional pattern; manual review required.",
  ) => {
    const previousEvent = lastEventByKind.get(kind) ?? Number.NEGATIVE_INFINITY;
    if (time - previousEvent < eventCooldown[kind]) return;
    lastEventByKind.set(kind, time);
    events.push({
      id: `auto-${kind}-${time.toFixed(2)}-${primary.track.id}`,
      time,
      kind,
      team: primary.track.team === 1 ? 1 : 0,
      playerId: primary.track.id,
      playerName: primary.track.name,
      secondaryPlayerId: secondary?.track.id,
      secondaryPlayerName: secondary?.track.name,
      label,
      confidence,
      evidence,
      evidenceDetail,
      position: { x: currentBallX, z: currentBallZ },
    });
  };

  for (
    let ballBase = 0;
    ballBase < dataset.ball.length;
    ballBase += dataset.ballStride
  ) {
    const time = dataset.ball[ballBase];
    if (!isReplayTimeLive(dataset, time)) {
      if (openPossessionSegment && time > openPossessionSegment.start) {
        openPossessionSegment.end = time;
        possessionSegments.push(openPossessionSegment);
      }
      openPossessionSegment = null;
      possessionOwner = null;
      candidateOwner = null;
      previousTime = time;
      continue;
    }
    const bx = dataset.ball[ballBase + 1];
    const by = dataset.ball[ballBase + 2];
    const bz = dataset.ball[ballBase + 3];
    currentBallX = bx;
    currentBallZ = bz;
    const delta = Math.max(0, Math.min(0.5, time - previousTime));
    previousTime = time;
    ball[gridCell(bx, bz)] += 1;

    let nearest: TrackCursor | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    const closeByTeam: [TrackCursor[], TrackCursor[]] = [[], []];
    let pressureCount = 0;
    for (const cursor of cursors) {
      const base = moveCursor(cursor, time);
      const samples = cursor.track.samples;
      if (!samples.length) continue;
      const px = samples[base + 1];
      const py = samples[base + 2];
      const pz = samples[base + 3];
      const cell = gridCell(px, pz);
      (cursor.track.team === 1 ? orange : blue)[cell] += 1;
      const playerGrid = playerGrids.get(cursor.track.id);
      if (playerGrid) playerGrid[cell] += 1;
      const distance = Math.hypot(px - bx, py - by, pz - bz);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = cursor;
      }
      if (distance < 720) {
        closeByTeam[cursor.track.team === 1 ? 1 : 0].push(cursor);
      }
      if (distance < 1450) pressureCount += 1;
    }
    pressure[gridCell(bx, bz)] += pressureCount;

    const nextCandidate =
      nearest && nearestDistance <= POSSESSION_DISTANCE && by < 520
        ? nearest
        : null;
    if (nextCandidate !== candidateOwner) {
      candidateOwner = nextCandidate;
      candidateSince = time;
    }
    if (
      candidateOwner !== possessionOwner &&
      time - candidateSince >= POSSESSION_CONFIRM_SECONDS
    ) {
      const previousOwner = possessionOwner;
      const previousPossessionDuration = time - possessionSince;
      possessionOwner = candidateOwner;
      if (openPossessionSegment && time > openPossessionSegment.start) {
        openPossessionSegment.end = time;
        possessionSegments.push(openPossessionSegment);
      }
      openPossessionSegment = {
        start: time,
        end: time,
        team: possessionOwner
          ? possessionOwner.track.team === 1
            ? 1
            : 0
          : null,
        playerId: possessionOwner?.track.id,
      };
      if (previousOwner && possessionOwner) {
        if (
          previousOwner.track.team !== possessionOwner.track.team &&
          previousPossessionDuration >= 0.8
        ) {
          pushEvent(
            "turnover",
            time,
            possessionOwner,
            `${possessionOwner.track.name} wins it back from ${previousOwner.track.name}`,
            0.82,
            previousOwner,
          );
        } else if (
          previousOwner.track.id !== possessionOwner.track.id &&
          previousPossessionDuration >= 0.65 &&
          time - lastPossessionChange > 1.1
        ) {
          pushEvent(
            "pass",
            time,
            previousOwner,
            `${previousOwner.track.name} → ${possessionOwner.track.name}`,
            0.68,
            possessionOwner,
          );
        }
      }
      lastPossessionChange = time;
      possessionSince = time;
    }

    if (possessionOwner) {
      possessionSeconds[possessionOwner.track.team === 1 ? 1 : 0] += delta;
    } else {
      neutralSeconds += delta;
    }

    if (
      closeByTeam[0].length &&
      closeByTeam[1].length &&
      time - lastChallenge > 2
    ) {
      const winner = possessionOwner ?? nearest;
      if (winner) {
        const opponent =
          closeByTeam[winner.track.team === 1 ? 0 : 1][0];
        pushEvent(
          "challenge",
          time,
          winner,
          `Challenge: ${winner.track.name}`,
          possessionOwner ? 0.77 : 0.58,
          opponent,
        );
        lastChallenge = time;
      }
    }

    for (const team of [0, 1] as const) {
      if (
        closeByTeam[team].length >= 2 &&
        closeByTeam[team === 0 ? 1 : 0].length === 0 &&
        time - lastDoubleCommit > 3
      ) {
        pushEvent(
          "double_commit",
          time,
          closeByTeam[team][0],
          `Double commit: ${closeByTeam[team][0].track.name} and ${closeByTeam[team][1].track.name}`,
          0.55,
          closeByTeam[team][1],
          "review_candidate",
          "Two teammates were close to the ball; intent is not confirmed.",
        );
        lastDoubleCommit = time;
      }
    }

    if (possessionOwner) {
      const team = possessionOwner.track.team === 1 ? 1 : 0;
      const attackZ = bz * directions[team];
      if (Math.abs(bx) > 2550 && attackZ > 1600) {
        wideEntry.set(team, { time, owner: possessionOwner });
      } else {
        const entry = wideEntry.get(team);
        if (
          entry &&
          time - entry.time <= 2.5 &&
          Math.abs(bx) < 1750 &&
          attackZ > 2200
        ) {
          pushEvent(
            "center",
            time,
            entry.owner,
            `Possible center by ${entry.owner.track.name}`,
            0.66,
            undefined,
            "review_candidate",
            "The ball moved from a wide lane toward the middle; touch attribution is indirect.",
          );
          wideEntry.delete(team);
        } else if (entry && time - entry.time > 2.5) {
          wideEntry.delete(team);
        }
      }
    }
  }

  if (openPossessionSegment) {
    openPossessionSegment.end =
      dataset.liveIntervals?.at(-1)?.end ?? dataset.duration;
    if (openPossessionSegment.end > openPossessionSegment.start) {
      possessionSegments.push(openPossessionSegment);
    }
    openPossessionSegment = null;
  }

  const reliableContacts = contacts.filter(
    (contact) =>
      contact.playerId &&
      contact.playerName &&
      contact.confidence >= 0.72 &&
      isReplayTimeLive(dataset, contact.time),
  );
  if (reliableContacts.length) {
    const detected = events.filter(
      (event) =>
        event.kind !== "turnover" &&
        event.kind !== "pass" &&
        event.kind !== "challenge",
    );
    const lastByKind = new Map<TacticalEventKind, number>();
    let previous: ReplayContact | null = null;
    const addContactEvent = (
      kind: TacticalEventKind,
      contact: ReplayContact,
      secondary: ReplayContact | null,
      label: string,
      confidence: number,
      cooldown: number,
      evidenceDetail: string,
    ) => {
      if (!contact.playerId || !contact.playerName) return;
      const last = lastByKind.get(kind) ?? Number.NEGATIVE_INFINITY;
      if (contact.time - last < cooldown) return;
      lastByKind.set(kind, contact.time);
      detected.push({
        id: `native-${kind}-${contact.id}`,
        time: contact.time,
        kind,
        team: contact.team,
        playerId: contact.playerId,
        playerName: contact.playerName,
        secondaryPlayerId: secondary?.playerId ?? undefined,
        secondaryPlayerName: secondary?.playerName ?? undefined,
        label,
        confidence,
        evidence: "derived",
        evidenceDetail,
        position: contact.position,
      });
    };
    const confirmedControl = (contact: ReplayContact) =>
      possessionSegments.some(
        (segment) =>
          segment.playerId === contact.playerId &&
          segment.end - segment.start >= 0.8 &&
          contact.time >= segment.start - 0.25 &&
          contact.time <= segment.end + 0.5,
      );
    for (const contact of reliableContacts) {
      if (previous) {
        const gap = contact.time - previous.time;
        if (contact.team !== previous.team) {
          if (gap <= 0.55) {
            addContactEvent(
              "challenge",
              contact,
              previous,
              `Real challenge: ${contact.playerName}`,
              Math.min(contact.confidence, previous.confidence, 0.98),
              4,
              `Opposing high-confidence touches were ${gap.toFixed(2)} s apart.`,
            );
          }
          if (gap <= 2 && confirmedControl(previous)) {
            addContactEvent(
              "turnover",
              contact,
              previous,
              `${contact.playerName} wins controlled possession from ${
                previous.playerName ?? "the opponent"
              }`,
              Math.min(contact.confidence, previous.confidence, 0.92),
              3.5,
              `Opponent touch followed at least 0.8 s of confirmed control within ${gap.toFixed(2)} s.`,
            );
          }
        } else if (
          previous.playerId !== contact.playerId &&
          gap >= 0.12 &&
          gap <= 3 &&
          Math.hypot(
            contact.position.x - previous.position.x,
            contact.position.z - previous.position.z,
          ) >= 600
        ) {
          addContactEvent(
            "pass",
            previous,
            contact,
            `${previous.playerName} → ${contact.playerName}`,
            Math.min(contact.confidence, previous.confidence, 0.94),
            2.5,
            `Two high-confidence teammate touches were ${gap.toFixed(2)} s and at least 6 m apart.`,
          );
        }
      }
      previous = contact;
    }
    events.length = 0;
    events.push(...detected.sort((left, right) => left.time - right.time));
  }

  const controlled = possessionSeconds[0] + possessionSeconds[1];
  const liveSeconds = dataset.liveDuration ?? Math.max(0, dataset.duration);
  const bluePercent = liveSeconds
    ? (possessionSeconds[0] / liveSeconds) * 100
    : 0;
  const orangePercent = liveSeconds
    ? (possessionSeconds[1] / liveSeconds) * 100
    : 0;
  const controlCoveragePercent = Math.min(100, bluePercent + orangePercent);
  const neutralPercent = Math.max(0, 100 - controlCoveragePercent);
  const plays = groupTacticalPlays(events, dataset.duration);
  const players: Record<string, number[]> = {};
  const playerMaxima: Record<string, number> = {};
  for (const [id, grid] of playerGrids) {
    players[id] = grid;
    playerMaxima[id] = maximum(grid);
  }
  const attackDirection = {
    blue: directions[0],
    orange: directions[1],
  } as const;
  const fifties = analyzeFifties(dataset, contacts, attackDirection);
  return {
    version: 5,
    events,
    contacts,
    fifties,
    fiftySummary: [
      summarizeFifties(fifties, 0),
      summarizeFifties(fifties, 1),
    ],
    plays,
    possessionSegments,
    possession: {
      blueSeconds: possessionSeconds[0],
      orangeSeconds: possessionSeconds[1],
      neutralSeconds: Math.max(neutralSeconds, liveSeconds - controlled),
      liveSeconds,
      bluePercent,
      orangePercent,
      neutralPercent,
      controlCoveragePercent,
    },
    attackDirection,
    heatmaps: {
      columns: GRID_COLUMNS,
      rows: GRID_ROWS,
      blue,
      orange,
      ball,
      pressure,
      players,
      maxima: {
        blue: maximum(blue),
        orange: maximum(orange),
        ball: maximum(ball),
        pressure: maximum(pressure),
        players: playerMaxima,
      },
    },
  };
}
