import type {
  RawReplayFramesData,
  ReplayModel,
  ReplayPlayerTrack,
} from "@rlrml/player";

export interface PlayerReplayStats {
  id: string;
  name: string;
  isTeamZero: boolean;
  score: number;
  goals: number;
  assists: number;
  shots: number;
  saves: number;
  demos: number;
  deaths: number;
  boostPickups: number;
  bigBoostPickups: number;
  boostUsed: number;
  maxSpeedKph: number;
  shootingPercent: number;
  averageShotSpeedKph: number;
  maxShotSpeedKph: number;
}

type ReplayWithAnalysis = ReplayModel & {
  analysisStats?: PlayerReplayStats[];
};

function normalizedName(name: string | null | undefined): string {
  return name?.trim().toLocaleLowerCase() ?? "";
}

function playerForEvent(
  players: ReplayPlayerTrack[],
  id: string | null | undefined,
  name: string | null | undefined,
) {
  if (id) {
    const byId = players.find((player) => player.id === id);
    if (byId) return byId;
  }
  const targetName = normalizedName(name);
  return targetName
    ? players.find((player) => normalizedName(player.name) === targetName)
    : undefined;
}

export function deriveReplayStats(
  replay: ReplayModel,
  rawMeta?: RawReplayFramesData["meta"],
): PlayerReplayStats[] {
  const precomputed = (replay as ReplayWithAnalysis).analysisStats;
  if (precomputed) return precomputed;

  const stats = new Map<string, PlayerReplayStats>();
  const nativeScores = new Map(
    [...(rawMeta?.team_zero ?? []), ...(rawMeta?.team_one ?? [])].map(
      (player) => [
        normalizedName(player.name),
        Number(player.stats?.Score ?? 0),
      ],
    ),
  );
  const shotSpeeds = new Map<string, number[]>();
  for (const player of replay.players) {
    let boostUsed = 0;
    let maxSpeed = 0;
    let previousBoost: number | null = null;
    for (const frame of player.frames) {
      if (frame.isPresent === false) {
        previousBoost = null;
        continue;
      }
      const boost = Math.max(0, Math.min(100, frame.boostFraction * 100));
      if (previousBoost !== null && boost < previousBoost) {
        boostUsed += previousBoost - boost;
      }
      previousBoost = boost;
      const velocity = frame.linearVelocity;
      if (velocity) {
        maxSpeed = Math.max(
          maxSpeed,
          Math.hypot(velocity.x, velocity.y, velocity.z) * 0.036,
        );
      }
    }
    stats.set(player.id, {
      id: player.id,
      name: player.name,
      isTeamZero: player.isTeamZero,
      score: nativeScores.get(normalizedName(player.name)) ?? 0,
      goals: 0,
      assists: 0,
      shots: 0,
      saves: 0,
      demos: 0,
      deaths: 0,
      boostPickups: 0,
      bigBoostPickups: 0,
      boostUsed: Math.round(boostUsed),
      maxSpeedKph: Math.round(maxSpeed),
      shootingPercent: 0,
      averageShotSpeedKph: 0,
      maxShotSpeedKph: 0,
    });
  }

  const increment = (
    player: ReplayPlayerTrack | undefined,
    field: "goals" | "assists" | "shots" | "saves" | "demos" | "deaths",
  ) => {
    if (player) stats.get(player.id)![field] += 1;
  };

  for (const event of replay.timelineEvents) {
    const player = playerForEvent(
      replay.players,
      event.playerId,
      event.playerName,
    );
    if (event.kind === "goal") increment(player, "goals");
    else if (event.kind === "assist") increment(player, "assists");
    else if (event.kind === "shot") {
      increment(player, "shots");
      const speed = event.shot?.ball_speed;
      if (player && typeof speed === "number" && Number.isFinite(speed)) {
        const values = shotSpeeds.get(player.id) ?? [];
        values.push(speed * 0.036);
        shotSpeeds.set(player.id, values);
      }
    }
    else if (event.kind === "save") increment(player, "saves");
    else if (event.kind === "demo") {
      increment(player, "demos");
      increment(
        playerForEvent(
          replay.players,
          event.secondaryPlayerId,
          event.secondaryPlayerName,
        ),
        "deaths",
      );
    }
  }

  for (const pad of replay.boostPads) {
    for (const event of pad.events) {
      if (event.available) continue;
      const player = playerForEvent(
        replay.players,
        event.playerId,
        event.playerName,
      );
      if (!player) continue;
      const playerStats = stats.get(player.id)!;
      playerStats.boostPickups += 1;
      if (pad.size === "big") playerStats.bigBoostPickups += 1;
    }
  }

  return replay.players.map((player) => {
    const value = stats.get(player.id)!;
    const speeds = shotSpeeds.get(player.id) ?? [];
    value.shootingPercent = value.shots
      ? (value.goals / value.shots) * 100
      : 0;
    value.averageShotSpeedKph = speeds.length
      ? speeds.reduce((total, speed) => total + speed, 0) / speeds.length
      : 0;
    value.maxShotSpeedKph = speeds.length ? Math.max(...speeds) : 0;
    return value;
  });
}
