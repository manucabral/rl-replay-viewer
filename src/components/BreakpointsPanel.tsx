import { memo, useState } from "react";
import { formatDuration } from "../lib/replays";
import type { ReplayBreakpoint } from "../lib/replayBreakpoints";

interface BreakpointsPanelProps {
  breakpoints: ReplayBreakpoint[];
  currentTime: number;
  duration: number;
  onAdd: (label: string) => void;
  onSeek: (time: number) => void;
  onRemove: (id: string) => void;
}

export const BreakpointsPanel = memo(function BreakpointsPanel({
  breakpoints,
  currentTime,
  duration,
  onAdd,
  onSeek,
  onRemove,
}: BreakpointsPanelProps) {
  const [label, setLabel] = useState("");

  const save = () => {
    onAdd(label);
    setLabel("");
  };

  return (
    <section className="breakpoints-panel" aria-label="Replay breakpoints">
      <header className="breakpoints-panel__head">
        <span>REPLAY NOTES</span>
        <strong>BREAKPOINTS</strong>
        <small>{breakpoints.length.toString().padStart(2, "0")} SAVED</small>
      </header>

      <div className="breakpoints-panel__capture">
        <time>{formatDuration(currentTime, true)}</time>
        <label>
          <span>OPTIONAL LABEL</span>
          <input
            aria-label="Breakpoint label"
            value={label}
            maxLength={80}
            placeholder={`Breakpoint ${String(breakpoints.length + 1).padStart(2, "0")}`}
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") save();
            }}
          />
        </label>
        <button type="button" onClick={save}>
          <span>＋</span> SAVE HERE
        </button>
        <small>Press M anywhere in the replay to save instantly.</small>
      </div>

      {breakpoints.length ? (
        <ol className="breakpoints-list">
          {breakpoints.map((breakpoint, index) => (
            <li key={breakpoint.id}>
              <button
                type="button"
                className="breakpoint-jump"
                onClick={() => onSeek(breakpoint.time)}
                aria-label={`Go to ${breakpoint.label} at ${formatDuration(breakpoint.time)}`}
              >
                <span>{String(index + 1).padStart(2, "0")}</span>
                <time>{formatDuration(breakpoint.time, true)}</time>
                <strong>{breakpoint.label}</strong>
                <i
                  style={{
                    width: `${(breakpoint.time / Math.max(duration, 0.01)) * 100}%`,
                  }}
                />
              </button>
              <button
                type="button"
                className="breakpoint-remove"
                aria-label={`Delete ${breakpoint.label}`}
                onClick={() => onRemove(breakpoint.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <div className="breakpoints-empty">
          <span>NO BREAKPOINTS YET</span>
          <p>
            Pause on a useful moment, save it here, and return to it with one
            click.
          </p>
        </div>
      )}
    </section>
  );
});
