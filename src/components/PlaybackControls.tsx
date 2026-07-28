import { useMemo } from "react";
import type {
  PlayerSnapshot,
  ReplayModel,
  ReplayPlayer,
} from "@rlrml/player";
import type { CameraMode } from "../types";
import type { ReplayBreakpoint } from "../lib/replayBreakpoints";
import {
  eventKindLabel,
  formatDuration,
} from "../lib/replays";
import {
  CameraIcon,
  ExpandIcon,
  PauseIcon,
  PlayIcon,
} from "./Icons";

interface PlaybackControlsProps {
  player: ReplayPlayer;
  replay: ReplayModel;
  snapshot: PlayerSnapshot;
  cameraMode: CameraMode;
  onCameraMode: (mode: CameraMode) => void;
  onFollowPlayer: (id: string | null) => void;
  directorEnabled: boolean;
  onDirector: () => void;
  drawingActive: boolean;
  onToggleDrawing: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onFullscreen: () => void;
  breakpoints: ReplayBreakpoint[];
  onSeekBreakpoint: (time: number) => void;
}

const PLAYBACK_RATES = [0.25, 0.5, 1, 2];

export function PlaybackControls({
  player,
  replay,
  snapshot,
  cameraMode,
  onCameraMode,
  onFollowPlayer,
  directorEnabled,
  onDirector,
  drawingActive,
  onToggleDrawing,
  soundEnabled,
  onToggleSound,
  onFullscreen,
  breakpoints,
  onSeekBreakpoint,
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
  return (
    <div className="playback-console">
      <div className="timeline-row">
        <span className="timeline-time">
          <small>TIME</small>
          <b>{formatDuration(snapshot.currentTime, true)}</b>
          <i>/</i>
          <span>{formatDuration(snapshot.duration)}</span>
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
            {breakpoints.map((breakpoint) => (
              <button
                key={breakpoint.id}
                type="button"
                className="event-marker event-marker--breakpoint"
                style={{
                  left: `${(breakpoint.time / Math.max(snapshot.duration, 0.01)) * 100}%`,
                }}
                title={`${breakpoint.label} · ${formatDuration(breakpoint.time)}`}
                aria-label={`Go to ${breakpoint.label} at ${formatDuration(breakpoint.time)}`}
                onClick={() => onSeekBreakpoint(breakpoint.time)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="control-row">
        <div className="transport-controls">
          <button
            className="play-button"
            aria-label={snapshot.playing ? "Pause" : "Play"}
            onClick={() => player.togglePlayback()}
          >
            {snapshot.playing ? <PauseIcon /> : <PlayIcon />}
            <span>{snapshot.playing ? "PAUSE" : "PLAY"}</span>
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
            ‹ PREV
          </button>
          <button
            aria-label="Next event"
            disabled={!nextEvent}
            onClick={() =>
              nextEvent && player.seek(nextEvent.seekTime ?? nextEvent.time)
            }
          >
            NEXT ›
          </button>
        </div>

        <div className="speed-controls" aria-label="Speed">
          <span className="control-label">SPEED</span>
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
            className={`director-button${directorEnabled ? " is-active" : ""}`}
            aria-pressed={directorEnabled}
            aria-label="Automatic director"
            title="Automatic cuts based on detected plays (D)"
            onClick={onDirector}
          >
            <i />
            DIRECTOR
          </button>
          <button
            className={`draw-button${drawingActive ? " is-active" : ""}`}
            aria-pressed={drawingActive}
            aria-label={drawingActive ? "Stop drawing" : "Draw on the replay"}
            title="Draw over the replay"
            onClick={onToggleDrawing}
          >
            ✎ DRAW
          </button>
          <button
            className={`sound-button${soundEnabled ? " is-active" : ""}`}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? "Mute replay sounds" : "Enable replay sounds"}
            title="Original replay sounds"
            onClick={onToggleSound}
          >
            {soundEnabled ? "◖))" : "◖×"} SOUND
          </button>
        </div>

        <button
          className="icon-button fullscreen-button"
          aria-label="Fullscreen"
          onClick={onFullscreen}
        >
          <ExpandIcon />
          <span>FULLSCREEN</span>
        </button>
      </div>
    </div>
  );
}
