import { memo } from "react";
import type { ReplayModel, PlayerSnapshot } from "@rlrml/player";
import { getReplayClock, getScoreAtTime } from "../lib/replays";
import type { ReplayMetadata } from "../types";

interface BroadcastHudProps {
  replay: ReplayModel;
  snapshot: PlayerSnapshot;
  metadata: ReplayMetadata;
}

export const BroadcastHud = memo(function BroadcastHud({
  replay,
  snapshot,
  metadata,
}: BroadcastHudProps) {
  const [blueScore, orangeScore] = getScoreAtTime(
    replay.timelineEvents,
    snapshot.currentTime,
  );
  const clock = getReplayClock(replay, snapshot.currentTime);
  const countdown = snapshot.activeMetadata?.kind === "kickoff-countdown"
    ? snapshot.activeMetadata.countdown
    : null;

  return (
    <div className="broadcast-hud" aria-live="polite">
      <section className="replay-dossier" aria-label="Replay details">
        <p>{metadata.date}</p>
        <h2>{metadata.title}</h2>
        <div>
          <span>{metadata.map}</span>
          <span>{metadata.mode}</span>
        </div>
      </section>

      <div className="scoreboard">
        <div className="scoreboard__team scoreboard__team--blue">
          <div>
            <strong>BLUE</strong>
            <small>{replay.teamZeroNames.join(" · ")}</small>
          </div>
          <span>{blueScore}</span>
        </div>
        <div className="scoreboard__clock">
          <strong>{clock.label}</strong>
          <small>{clock.overtime ? "OVERTIME" : "MATCH CLOCK"}</small>
        </div>
        <div className="scoreboard__team scoreboard__team--orange">
          <span>{orangeScore}</span>
          <div>
            <strong>ORANGE</strong>
            <small>{replay.teamOneNames.join(" · ")}</small>
          </div>
        </div>
      </div>

      {countdown !== null && countdown > 0 ? (
        <div className="kickoff-countdown" aria-label={`Kickoff in ${countdown}`}>
          <span>{Math.ceil(countdown)}</span>
          <small>GET READY</small>
        </div>
      ) : null}
    </div>
  );
});
