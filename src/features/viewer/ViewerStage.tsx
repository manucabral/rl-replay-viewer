import type { RefObject } from "react";
import { BroadcastHud } from "../../components/BroadcastHud";
import { FileIcon } from "../../components/Icons";
import { PerformanceDiagnostics } from "../../components/PerformanceDiagnostics";
import { PlaybackControls } from "../../components/PlaybackControls";
import { EmptyStage, ErrorStage, LoadingStage } from "../../components/StageStates";
import { TabScoreboard } from "../../components/TabScoreboard";
import { TelestratorOverlay } from "../../components/TelestratorOverlay";
import type { ReplayBreakpoint } from "../../lib/replayBreakpoints";
import type { ReplayLoadState, ReplaySession } from "../../types";
import type { ViewerControls } from "./useViewerControls";

interface ViewerStageProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  stageRef: RefObject<HTMLElement | null>;
  selectedId: string | null;
  session: ReplaySession | null;
  loadState: ReplayLoadState;
  dragging: boolean;
  analysisOpen: boolean;
  lastFolderName: string | null;
  controls: ViewerControls;
  breakpoints: ReplayBreakpoint[];
  onOpenFiles: () => void;
  onReopenFolder: () => void;
  onRetry: () => void;
}

export function ViewerStage({
  viewportRef,
  stageRef,
  selectedId,
  session,
  loadState,
  dragging,
  analysisOpen,
  lastFolderName,
  controls,
  breakpoints,
  onOpenFiles,
  onReopenFolder,
  onRetry,
}: ViewerStageProps) {
  const isBusy = ["reading", "loading-engine", "parsing", "mounting"].includes(
    loadState.status,
  );
  const showPerformanceDiagnostics =
    import.meta.env.DEV ||
    (typeof location !== "undefined" &&
      new URLSearchParams(location.search).has("diag"));
  const reviewProgress =
    session && controls.guidedReview
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((session.snapshot.currentTime - controls.guidedReview.start) /
                Math.max(
                  0.01,
                  controls.guidedReview.end - controls.guidedReview.start,
                )) *
                100,
            ),
          ),
        )
      : 0;

  return (
    <section
      className={`viewer-stage${dragging ? " is-dragging" : ""}${
        analysisOpen ? " is-analysis-open" : ""
      }${controls.scoreboardOpen ? " is-scoreboard-open" : ""}`}
      ref={stageRef}
      aria-label="Replay 3D viewer"
    >
      <div
        ref={viewportRef}
        className={`three-viewport${session ? " is-visible" : ""}`}
      />

      {!session && loadState.status === "idle" ? (
        <EmptyStage
          dragging={dragging}
          onOpenFiles={onOpenFiles}
          lastFolderName={lastFolderName}
          onReopenFolder={onReopenFolder}
        />
      ) : null}
      {isBusy ? <LoadingStage loadState={loadState} /> : null}
      {loadState.status === "error" && loadState.error ? (
        <ErrorStage
          message={loadState.error}
          onRetry={onRetry}
          onChooseAnother={onOpenFiles}
        />
      ) : null}

      {session ? (
        <>
          <BroadcastHud
            replay={session.replay}
            snapshot={session.snapshot}
            metadata={session.metadata}
          />
          {showPerformanceDiagnostics ? (
            <PerformanceDiagnostics viewportRef={viewportRef} />
          ) : null}
          <TelestratorOverlay key={selectedId} active={controls.drawingActive} />
          {controls.scoreboardOpen ? (
            <TabScoreboard
              replay={session.replay}
              player={session.player}
              tactical={session.tactical}
              currentTime={session.snapshot.currentTime}
            />
          ) : null}
          {controls.cameraMode === "free" ? (
            <div className="camera-readout" aria-label="Free camera controls">
              <div>
                <small>FREE CAMERA</small>
                <strong>WASD · CTRL ↑ · SHIFT ↓ · LMB LOOK</strong>
              </div>
            </div>
          ) : null}
          {controls.directorEnabled ? (
            <div
              className={`director-readout${
                controls.directorTeam === 1
                  ? " is-orange"
                  : controls.directorTeam === 0
                    ? " is-blue"
                    : ""
              }`}
              aria-label="Automatic director active"
            >
              <i />
              <span>
                <small>AUTO DIRECTOR · D</small>
                <strong>{controls.directorLabel}</strong>
              </span>
            </div>
          ) : null}
          {controls.guidedReview ? (
            <div
              className={`guided-review-readout${
                controls.guidedReview.status === "complete" ? " is-complete" : ""
              }`}
              aria-label="Guided review active"
            >
              <span>
                <small>
                  {controls.guidedReview.status === "complete"
                    ? "REVIEW COMPLETE"
                    : controls.guidedReview.loop
                      ? "REVIEW · LOOP"
                      : "REVIEW IN PROGRESS"}
                </small>
                <strong>{controls.guidedReview.label}</strong>
                <time>{controls.guidedReview.speed}× · {reviewProgress}%</time>
              </span>
              <button onClick={controls.stopGuidedReview}>STOP</button>
            </div>
          ) : null}
          <PlaybackControls
            player={session.player}
            replay={session.replay}
            snapshot={session.snapshot}
            cameraMode={controls.cameraMode}
            onCameraMode={controls.changeCameraMode}
            onFollowPlayer={controls.followPlayer}
            directorEnabled={controls.directorEnabled}
            onDirector={controls.toggleDirector}
            drawingActive={controls.drawingActive}
            onToggleDrawing={controls.toggleDrawing}
            soundEnabled={controls.soundEnabled}
            onToggleSound={controls.toggleSound}
            onFullscreen={() => void controls.toggleFullscreen()}
            breakpoints={breakpoints}
            onSeekBreakpoint={controls.seekReplay}
          />
        </>
      ) : null}

      {dragging ? (
        <div className="global-drop-overlay">
          <FileIcon />
          <strong>DROP THE REPLAY</strong>
          <span>Processed locally</span>
        </div>
      ) : null}
    </section>
  );
}
