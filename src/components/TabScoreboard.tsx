import { memo, useMemo } from "react";
import type { ReplayModel, ReplayPlayer } from "@rlrml/player";
import type { TacticalAnalysis } from "../lib/tacticalAnalysis";
import {
  buildScoreboardIndex,
  scoreboardPlayersAtTime,
  type ScoreboardPlayerAtTime,
} from "../lib/scoreboardStats";
import { getReplayClock, getScoreAtTime } from "../lib/replays";

interface TabScoreboardProps {
  replay: ReplayModel;
  player: ReplayPlayer;
  tactical: TacticalAnalysis;
  currentTime: number;
}

function TeamColumn({
  players,
  label,
  score,
  className,
}: {
  players: ScoreboardPlayerAtTime[];
  label: string;
  score: number;
  className: string;
}) {
  const shots = players.reduce((total, player) => total + player.shots, 0);
  const saves = players.reduce((total, player) => total + player.saves, 0);
  const fifties = players.reduce(
    (totals, player) => {
      totals[0] += player.fiftiesWon;
      totals[1] += player.fiftiesNeutral;
      totals[2] += player.fiftiesLost;
      return totals;
    },
    [0, 0, 0],
  );
  return (
    <section className={`tab-scoreboard__team ${className}`}>
      <header>
        <strong>{label}</strong>
        <span>{score}</span>
      </header>
      <div className="tab-scoreboard__team-summary">
        <span>{shots} SHOTS</span>
        <span>{saves} SAVES</span>
        <span>{fifties.join("-")} 50s</span>
      </div>
      <div className="tab-scoreboard__row tab-scoreboard__row--head">
        <span>PLAYER</span>
        <span>G</span>
        <span>A</span>
        <span>SH</span>
        <span>SV</span>
        <span>D</span>
        <span>T</span>
        <span>50 W-N-L</span>
        <span>BOOST</span>
      </div>
      {players.map((player) => (
        <div className="tab-scoreboard__row" key={player.id}>
          <span className="tab-scoreboard__name">{player.name}</span>
          <span>{player.goals}</span>
          <span>{player.assists}</span>
          <span>{player.shots}</span>
          <span>{player.saves}</span>
          <span>{player.demos}</span>
          <span>{player.touches}</span>
          <span>
            {player.fiftiesWon}-{player.fiftiesNeutral}-{player.fiftiesLost}
          </span>
          <span className={player.boost <= 20 ? "is-low-boost" : ""}>
            {player.boost}
          </span>
        </div>
      ))}
    </section>
  );
}

export const TabScoreboard = memo(function TabScoreboard({
  replay,
  player,
  tactical,
  currentTime,
}: TabScoreboardProps) {
  const index = useMemo(
    () => buildScoreboardIndex(replay, tactical),
    [replay, tactical],
  );
  const players = useMemo(() => {
    const boosts = new Map<string, number>();
    for (const indexed of index.players) {
      const entity =
        player.adapter.players.get(indexed.id) ??
        player.adapter.getPlayer(indexed.name);
      if (entity) boosts.set(indexed.id, entity.boost);
    }
    return scoreboardPlayersAtTime(index, currentTime, boosts);
  }, [currentTime, index, player]);
  const [blueScore, orangeScore] = getScoreAtTime(
    replay.timelineEvents,
    currentTime,
  );
  const clock = getReplayClock(replay, currentTime);
  const blue = players.filter((candidate) => candidate.team === 0);
  const orange = players.filter((candidate) => candidate.team === 1);

  return (
    <div
      className="tab-scoreboard"
      role="status"
      aria-label="Match scoreboard"
      data-current-time={currentTime.toFixed(2)}
    >
      <div className="tab-scoreboard__clock">
        <strong>{clock.label}</strong>
        <span>{clock.overtime ? "OVERTIME" : "MATCH"}</span>
      </div>
      <div className="tab-scoreboard__teams">
        <TeamColumn
          players={blue}
          label="BLUE"
          score={blueScore}
          className="is-blue"
        />
        <TeamColumn
          players={orange}
          label="ORANGE"
          score={orangeScore}
          className="is-orange"
        />
      </div>
    </div>
  );
});
