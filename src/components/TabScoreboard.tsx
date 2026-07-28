import { memo, useMemo } from "react";
import type { ReplayModel } from "@rlrml/player";
import { deriveReplayStats, type PlayerReplayStats } from "../lib/replayStats";
import { getScoreAtTime } from "../lib/replays";

interface TabScoreboardProps {
  replay: ReplayModel;
  currentTime: number;
}

/** Rough Rocket League-style point weighting — the exact in-game formula
 * isn't exposed by the replay format, so this approximates the on-screen
 * ranking order (goals dominate, then assists/saves, then shots/demos). */
function estimatePoints(player: PlayerReplayStats): number {
  return (
    player.goals * 100 +
    player.assists * 50 +
    player.saves * 50 +
    player.shots * 20 +
    player.demos * 10
  );
}

function TeamColumn({
  players,
  label,
  score,
  className,
  mvpId,
}: {
  players: PlayerReplayStats[];
  label: string;
  score: number;
  className: string;
  mvpId: string | null;
}) {
  return (
    <div className={`tab-scoreboard__team ${className}`}>
      <header>
        <strong>{label}</strong>
        <span>{score}</span>
      </header>
      <div className="tab-scoreboard__row tab-scoreboard__row--head">
        <span>PLAYER</span>
        <span title="Estimated ranking points — not the exact in-game formula">
          PTS*
        </span>
        <span>G</span>
        <span>A</span>
        <span>SH</span>
        <span>SV</span>
        <span>D</span>
        <span>BOOST</span>
        <span>SPEED</span>
      </div>
      {players.map((player) => (
        <div className="tab-scoreboard__row" key={player.id}>
          <span className="tab-scoreboard__name">
            {player.name}
            {player.id === mvpId ? (
              <b className="tab-scoreboard__mvp" title="Most valuable player">
                MVP
              </b>
            ) : null}
          </span>
          <span>{estimatePoints(player)}</span>
          <span>{player.goals}</span>
          <span>{player.assists}</span>
          <span>{player.shots}</span>
          <span>{player.saves}</span>
          <span>{player.demos}</span>
          <span>{player.boostUsed}</span>
          <span>{player.maxSpeedKph}</span>
        </div>
      ))}
    </div>
  );
}

export const TabScoreboard = memo(function TabScoreboard({
  replay,
  currentTime,
}: TabScoreboardProps) {
  const stats = useMemo(() => deriveReplayStats(replay), [replay]);
  const [blueScore, orangeScore] = getScoreAtTime(
    replay.timelineEvents,
    currentTime,
  );
  const blue = useMemo(
    () =>
      stats
        .filter((player) => player.isTeamZero)
        .sort((a, b) => estimatePoints(b) - estimatePoints(a)),
    [stats],
  );
  const orange = useMemo(
    () =>
      stats
        .filter((player) => !player.isTeamZero)
        .sort((a, b) => estimatePoints(b) - estimatePoints(a)),
    [stats],
  );
  const mvpId = useMemo(() => {
    let best: PlayerReplayStats | null = null;
    for (const player of stats) {
      if (!best || estimatePoints(player) > estimatePoints(best)) best = player;
    }
    return best && estimatePoints(best) > 0 ? best.id : null;
  }, [stats]);

  return (
    <div className="tab-scoreboard" role="status" aria-label="Match scoreboard">
      <TeamColumn
        players={blue}
        label="BLUE"
        score={blueScore}
        className="is-blue"
        mvpId={mvpId}
      />
      <TeamColumn
        players={orange}
        label="ORANGE"
        score={orangeScore}
        className="is-orange"
        mvpId={mvpId}
      />
    </div>
  );
});
