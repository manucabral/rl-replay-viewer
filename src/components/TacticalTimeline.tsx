import { memo, useMemo, useState } from "react";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import type {
  TacticalAnalysis,
  TacticalPlay,
} from "../lib/tacticalAnalysis";
import { formatDuration } from "../lib/replays";

interface TacticalTimelineProps {
  dataset: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  currentTime: number;
  onSeek: (time: number) => void;
}

type TeamFilter = "all" | "blue" | "orange";

const KIND_LABELS: Record<TacticalPlay["keyEventKind"], string> = {
  turnover: "RECOVERY",
  pass: "PASS",
  challenge: "CHALLENGE",
  center: "CENTER",
  double_commit: "POSSIBLE OVERLAP",
};

function TacticalThumbnail({ play }: { play: TacticalPlay }) {
  const x = 8 + ((play.position.x + 4096) / 8192) * 68;
  const y = 5 + ((5120 - play.position.z) / 10240) * 48;
  const color = play.team === 1 ? "#ff7a1a" : "#26b9ff";
  return (
    <svg
      className="play-thumbnail"
      viewBox="0 0 84 58"
      role="img"
      aria-label={`Play position: ${play.title}`}
    >
      <rect x="7" y="4" width="70" height="50" rx="9" />
      <path d="M7 29h70M42 4v50" />
      <circle cx="42" cy="29" r="7" />
      <circle cx={x} cy={y} r="4.5" fill={color} />
      <circle cx={x} cy={y} r="1.5" fill="#f5f7ed" />
    </svg>
  );
}

export const TacticalTimeline = memo(function TacticalTimeline({
  dataset,
  tactical,
  currentTime,
  onSeek,
}: TacticalTimelineProps) {
  const [teamFilter, setTeamFilter] = useState<TeamFilter>("all");
  const [playerFilter, setPlayerFilter] = useState("all");
  const names = useMemo(
    () => new Map(dataset.players.map((player) => [player.id, player.name])),
    [dataset.players],
  );
  const plays = useMemo(
    () =>
      tactical.plays.filter(
        (play) =>
          (teamFilter === "all" ||
            play.team === (teamFilter === "blue" ? 0 : 1)) &&
          (playerFilter === "all" || play.playerIds.includes(playerFilter)),
      ),
    [playerFilter, tactical.plays, teamFilter],
  );
  const duration = Math.max(dataset.duration, 0.01);

  return (
    <div className="tactical-timeline">
      <header className="tactical-timeline__summary">
        <div>
          <span>MATCH SEQUENCE</span>
          <strong>{tactical.plays.length} REVIEW SEQUENCES</strong>
        </div>
        <small>
          CONTROL {tactical.possession.bluePercent.toFixed(0)} /{" "}
          {tactical.possession.orangePercent.toFixed(0)} · COVERAGE{" "}
          {tactical.possession.controlCoveragePercent.toFixed(0)}%
        </small>
      </header>

      <div className="possession-ribbon" aria-label="Possession over the course of the match">
        {tactical.possessionSegments.map((segment, index) => (
          <button
            key={`${segment.start}-${index}`}
            className={
              segment.team === null
                ? "is-neutral"
                : segment.team === 1
                  ? "is-orange"
                  : "is-blue"
            }
            style={{
              left: `${(segment.start / duration) * 100}%`,
              width: `${Math.max(0.2, ((segment.end - segment.start) / duration) * 100)}%`,
            }}
            title={`${formatDuration(segment.start)}–${formatDuration(segment.end)} · ${
              segment.playerId ? names.get(segment.playerId) : "No control"
            }`}
            onClick={() => onSeek(segment.start)}
          />
        ))}
        <i style={{ left: `${(currentTime / duration) * 100}%` }} />
      </div>
      <div className="possession-ribbon__legend">
        <span className="is-blue">BLUE</span>
        <span>CONTROL WINDOWS · NEUTRAL INCLUDED</span>
        <span className="is-orange">ORANGE</span>
      </div>

      <div className="tactical-filters">
        <div aria-label="Filter plays by team">
          {(
            [
              ["all", "ALL"],
              ["blue", "BLUE"],
              ["orange", "ORANGE"],
            ] as Array<[TeamFilter, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              className={teamFilter === value ? "is-active" : ""}
              onClick={() => setTeamFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <label>
          PLAYER
          <select
            value={playerFilter}
            onChange={(event) => setPlayerFilter(event.target.value)}
          >
            <option value="all">All</option>
            {dataset.players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="tactical-play-list">
        {plays.length ? (
          plays.map((play) => {
            const active = currentTime >= play.start && currentTime <= play.end;
            return (
              <button
                key={play.id}
                className={`${play.team === 1 ? "is-orange" : "is-blue"}${
                  active ? " is-active" : ""
                }`}
                onClick={() => onSeek(play.start)}
              >
                <TacticalThumbnail play={play} />
                <span>
                  <i>{KIND_LABELS[play.keyEventKind]}</i>
                  <strong>{play.title}</strong>
                  <small>{play.summary}</small>
                  <em>
                    {play.playerIds
                      .map((id) => names.get(id))
                      .filter(Boolean)
                      .join(" · ")}
                  </em>
                </span>
                <time>
                  {formatDuration(play.start)}
                  <small>{Math.round(play.confidence * 100)}%</small>
                </time>
              </button>
            );
          })
        ) : (
          <p>No plays match the selected filters.</p>
        )}
      </div>
    </div>
  );
});
