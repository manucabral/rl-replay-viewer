import type { ReplayLoadState } from "../types";
import { progressLabel, progressPercent } from "../lib/replays";
import { FileIcon, RocketIcon, UploadIcon, WarningIcon } from "./Icons";

interface EmptyStageProps {
  dragging: boolean;
  onOpenFiles: () => void;
  lastFolderName?: string | null;
  onReopenFolder?: () => void;
}

export function EmptyStage({
  dragging,
  onOpenFiles,
  lastFolderName,
  onReopenFolder,
}: EmptyStageProps) {
  return (
    <div className={`empty-stage${dragging ? " is-dragging" : ""}`}>
      <div className="field-grid" aria-hidden="true">
        <div className="field-grid__circle" />
        <div className="field-grid__line" />
      </div>
      <div className="empty-stage__orbit" aria-hidden="true">
        <span />
        <span />
        <span />
        <RocketIcon />
      </div>
      <p className="eyebrow">FRAME-PERFECT LOCAL PLAYBACK</p>
      <h2>
        RELIVE
        <br />
        <em>EVERY PLAY.</em>
      </h2>
      <p className="empty-stage__description">
        Load a saved replay to rebuild the match in 3D, follow any player and
        step through every event.
      </p>
      <button className="stage-cta" onClick={onOpenFiles}>
        <UploadIcon />
        Choose .replay file
      </button>
      {lastFolderName && onReopenFolder ? (
        <button className="stage-cta stage-cta--ghost" onClick={onReopenFolder}>
          <FileIcon />
          Reopen "{lastFolderName}"
        </button>
      ) : null}
      <div className="drop-instruction">
        <FileIcon />
        <span>or drop it anywhere in the viewer</span>
      </div>
    </div>
  );
}

export function LoadingStage({ loadState }: { loadState: ReplayLoadState }) {
  const percent = progressPercent(loadState.progress);
  const isIndeterminate =
    loadState.status === "reading" ||
    loadState.status === "loading-engine" ||
    loadState.status === "mounting";
  const labels = {
    reading: "Reading local file",
    "loading-engine": "Starting up 3D engine",
    parsing: progressLabel(loadState.progress?.stage),
    mounting: "Loading stadium and cars",
  } as const;
  const label =
    loadState.status in labels
      ? labels[loadState.status as keyof typeof labels]
      : "Preparing replay";

  return (
    <div className="loading-stage" role="status" aria-live="polite">
      <div className="loading-stage__number">
        {isIndeterminate ? "//" : Math.round(percent).toString().padStart(2, "0")}
        <small>{isIndeterminate ? "INIT" : "%"}</small>
      </div>
      <div className="loading-stage__copy">
        <p className="eyebrow">MATCH DATA INGEST</p>
        <h2>{label}</h2>
        <div className="loading-track">
          <span
            className={isIndeterminate ? "is-indeterminate" : ""}
            style={isIndeterminate ? undefined : { width: `${percent}%` }}
          />
        </div>
        <p>
          {loadState.progress?.processedFrames
            ? `${loadState.progress.processedFrames.toLocaleString("en-US")} frames processed`
            : "Everything happens inside this browser."}
        </p>
      </div>
    </div>
  );
}

export function ErrorStage({
  message,
  onRetry,
  onChooseAnother,
}: {
  message: string;
  onRetry: () => void;
  onChooseAnother: () => void;
}) {
  return (
    <div className="error-stage" role="alert">
      <div className="error-stage__icon">
        <WarningIcon />
      </div>
      <p className="eyebrow">REPLAY INTERRUPTED</p>
      <h2>We couldn't open this match</h2>
      <p>{message}</p>
      <button className="stage-cta" onClick={onRetry}>
        <RocketIcon />
        Retry this replay
      </button>
      <button className="stage-cta stage-cta--ghost" onClick={onChooseAnother}>
        <UploadIcon />
        Choose another file
      </button>
    </div>
  );
}
