import { useMemo } from "react";
import type {
  CameraPlugin,
  PlayerSnapshot,
  ReplayModel,
  ReplayPlayer,
} from "@rlrml/player";
import type { CameraMode } from "../types";
import {
  eventKindLabel,
  formatDuration,
} from "../lib/replays";
import {
  BackIcon,
  CameraIcon,
  CrosshairIcon,
  ExpandIcon,
  ForwardIcon,
  PauseIcon,
  PlayIcon,
} from "./Icons";

interface PlaybackControlsProps {
  player: ReplayPlayer;
  replay: ReplayModel;
  snapshot: PlayerSnapshot;
  cameraMode: CameraMode;
  ballCam: boolean | null;
  onCameraMode: (mode: CameraMode) => void;
  onFollowPlayer: (id: string | null) => void;
  onBallCam: (value: boolean | null) => void;
  directorEnabled: boolean;
  onDirector: () => void;
  onFullscreen: () => void;
}

const PLAYBACK_RATES = [0.25, 0.5, 1, 2];

function cameraPlugin(player: ReplayPlayer): CameraPlugin | null {
  return (player.getPlugins().find((plugin) => plugin.id === "camera") ??
    null) as CameraPlugin | null;
}

export function PlaybackControls({
  player,
  replay,
  snapshot,
  cameraMode,
  ballCam,
  onCameraMode,
  onFollowPlayer,
  onBallCam,
  directorEnabled,
  onDirector,
  onFullscreen,
}: PlaybackControlsProps) {
  const eventMarkers = useMemo(
    () =>
      replay.timelineEvents.filter((event) =>
        [
          "goal",
          "assist",
          "shot",
          "save",
          "demo",
          "bookmark",
          "turnover",
          "center",
        ].includes(event.kind),
      ),
    [replay.timelineEvents],
  );
  const previousEvent = [...eventMarkers]
    .reverse()
    .find((event) => event.time < snapshot.currentTime - 0.25);
  const nextEvent = eventMarkers.find(
    (event) => event.time > snapshot.currentTime + 0.25,
  );
  const ballCamLabel =
    ballCam === null ? "AUTO" : ballCam ? "BALL" : "CAR";

  function cycleBallCam() {
    const next = ballCam === null ? true : ballCam ? false : null;
    cameraPlugin(player)?.setBallCam(next);
    player.setBallCamEnabled(next);
    onBallCam(next);
  }

  return (
    <div className="playback-console">
      <div className="timeline-row">
        <span className="timeline-time">
          {formatDuration(snapshot.currentTime, true)}
        </span>
        <div className="timeline-shell">
          <input
            aria-label="Playback time"
            type="range"
            min="0"
            max={Math.max(0.01, snapshot.duration)}
            step="0.01"
            value={Math.min(snapshot.currentTime, snapshot.duration)}
            onChange={(event) => player.seek(Number(event.target.value))}
            style={
              {
                "--timeline-progress": `${(snapshot.currentTime / Math.max(snapshot.duration, 0.01)) * 100}%`,
              } as React.CSSProperties
            }
          />
          <div className="event-markers">
            {eventMarkers.map((event, index) => (
              <button
                key={event.id ?? `${event.kind}-${event.time}-${index}`}
                type="button"
                className={`event-marker event-marker--${event.kind}${
                  event.isTeamZero === false ? " is-orange" : ""
                }`}
                style={{
                  left: `${(event.time / Math.max(snapshot.duration, 0.01)) * 100}%`,
                }}
                title={`${eventKindLabel(event.kind)} · ${event.playerName ?? ""} · ${formatDuration(event.time)}`}
                aria-label={`Go to ${eventKindLabel(event.kind)} by ${
                  event.playerName ?? "player"
                } at ${formatDuration(event.time)}`}
                onClick={() => player.seek(event.seekTime ?? event.time)}
              />
            ))}
          </div>
        </div>
        <span className="timeline-time">
          {formatDuration(snapshot.duration)}
        </span>
      </div>

      <div className="control-row">
        <div className="transport-controls">
          <button
            className="icon-button"
            aria-label="Previous frame"
            onClick={() => player.stepBackwardFrame()}
          >
            <BackIcon />
          </button>
          <button
            className="play-button"
            aria-label={snapshot.playing ? "Pause" : "Play"}
            onClick={() => player.togglePlayback()}
          >
            {snapshot.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            className="icon-button"
            aria-label="Next frame"
            onClick={() => player.stepForwardFrame()}
          >
            <ForwardIcon />
          </button>
        </div>
        <div className="timeline-event-nav">
          <button
            aria-label="Previous event"
            disabled={!previousEvent}
            onClick={() =>
              previousEvent &&
              player.seek(previousEvent.seekTime ?? previousEvent.time)
            }
          >
            ‹ EVENT
          </button>
          <button
            aria-label="Next event"
            disabled={!nextEvent}
            onClick={() =>
              nextEvent && player.seek(nextEvent.seekTime ?? nextEvent.time)
            }
          >
            EVENT ›
          </button>
        </div>

        <div className="speed-controls" aria-label="Speed">
          {PLAYBACK_RATES.map((rate) => (
            <button
              key={rate}
              className={snapshot.speed === rate ? "is-active" : ""}
              onClick={() => player.setPlaybackRate(rate)}
            >
              {rate}×
            </button>
          ))}
        </div>

        <div className="console-divider" />

        <div className="camera-controls">
          <span className="control-label">
            <CameraIcon />
            CAMERA
          </span>
          <select
            value={cameraMode}
            onChange={(event) => onCameraMode(event.target.value as CameraMode)}
            aria-label="Camera mode"
          >
            <option value="orbit">Orbit</option>
            <option value="free">Free</option>
            <option value="ballOrbit">Ball orbit</option>
            <option value="follow">Follow player</option>
          </select>
          <select
            value={snapshot.attachedPlayerId ?? ""}
            onChange={(event) => {
              const id = event.target.value || null;
              onFollowPlayer(id);
            }}
            aria-label="Followed player"
          >
            <option value="">No player</option>
            {replay.players.map((track) => (
              <option value={track.id} key={track.id}>
                {track.name}
              </option>
            ))}
          </select>
          <button
            className={`ballcam-button${ballCam === true ? " is-active" : ""}`}
            onClick={cycleBallCam}
            title="Toggle between auto, ball and car camera (B)"
          >
            <CrosshairIcon />
            {ballCamLabel}
          </button>
          <button
            className={`director-button${directorEnabled ? " is-active" : ""}`}
            aria-pressed={directorEnabled}
            aria-label="Automatic director"
            title="Automatic cuts based on detected plays (D)"
            onClick={onDirector}
          >
            <i />
            DIR
          </button>
        </div>

        <button
          className="icon-button fullscreen-button"
          aria-label="Fullscreen"
          onClick={onFullscreen}
        >
          <ExpandIcon />
        </button>
      </div>
    </div>
  );
}
