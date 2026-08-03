import { useCallback, useEffect, useRef, useState } from "react";
import { ReplayLibrary } from "../components/ReplayLibrary";
import { DEFAULT_ADVANCED_RENDER_SETTINGS } from "../lib/renderSettings";
import { useReplayBreakpoints } from "../hooks/useReplayBreakpoints";
import { useReplaySession } from "../hooks/useReplaySession";
import { useReplayLibrary } from "../features/replay-library/useReplayLibrary";
import { useHudActivity } from "../features/viewer/useHudActivity";
import { useViewerControls } from "../features/viewer/useViewerControls";
import { ViewerHeader } from "../features/viewer/ViewerHeader";
import { ViewerStage } from "../features/viewer/ViewerStage";
import { RightInspector } from "../features/workspace/RightInspector";
import { useRenderQuality } from "../features/workspace/useRenderQuality";
import { useReplayDropZone } from "../features/workspace/useReplayDropZone";
import { useWorkspaceLayout } from "../features/workspace/useWorkspaceLayout";
import type { ReplayListItem } from "../types";

export function App() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { quality, changeQuality } = useRenderQuality();
  const {
    loadState,
    session,
    player,
    loadReplay,
    clear,
    preloadReplay,
    cancelPreload,
    preloadStates,
  } = useReplaySession(
    viewportRef,
    quality,
    DEFAULT_ADVANCED_RENDER_SETTINGS,
  );
  const { breakpoints, addBreakpoint, removeBreakpoint } =
    useReplayBreakpoints(selectedId, session?.snapshot.duration ?? 0);
  const layout = useWorkspaceLayout({
    hasSession: Boolean(session),
    loadStatus: loadState.status,
    selectedId,
  });
  const wakeHud = useHudActivity(stageRef, Boolean(session));
  const addBreakpointAtCurrentTime = useCallback(
    (label = "") => {
      if (!session) return;
      addBreakpoint(session.snapshot.currentTime, label);
    },
    [addBreakpoint, session],
  );
  const controls = useViewerControls({
    viewportRef,
    stageRef,
    session,
    playerRef: player,
    loadStatus: loadState.status,
    wakeHud,
    toggleLibrary: layout.toggleLibrary,
    openBreakpoints: layout.openBreakpoints,
    addBreakpointAtCurrentTime,
  });

  const selectReplay = useCallback(
    (item: ReplayListItem) => {
      setSelectedId(item.id);
      layout.closeInspector();
      controls.resetForReplay();
      void loadReplay(item);
    },
    [controls.resetForReplay, layout.closeInspector, loadReplay],
  );
  const removeSelectedReplay = useCallback(() => {
    setSelectedId(null);
    controls.resetForReplay();
    clear();
  }, [clear, controls.resetForReplay]);
  const library = useReplayLibrary({
    selectedId,
    onSelect: selectReplay,
    onRemoveSelected: removeSelectedReplay,
  });
  const dropZone = useReplayDropZone(library.addFiles);

  useEffect(() => {
    if (
      !session ||
      session.snapshot.playing ||
      loadState.status !== "ready" ||
      !selectedId
    ) {
      return;
    }
    const selectedIndex = library.items.findIndex(
      (item) => item.id === selectedId,
    );
    const nextReplay = library.items[selectedIndex + 1];
    if (!nextReplay) return;
    void preloadReplay(nextReplay);
    return () => cancelPreload(nextReplay.id);
  }, [
    cancelPreload,
    library.items,
    loadState.status,
    preloadReplay,
    selectedId,
    session?.snapshot.playing,
  ]);

  const retrySelectedReplay = useCallback(() => {
    const selected = library.items.find((item) => item.id === selectedId);
    if (selected) selectReplay(selected);
    else library.openFiles();
  }, [library.items, library.openFiles, selectReplay, selectedId]);
  const inspectorOpen = layout.inspector !== "closed";

  return (
    <div
      className={`app-shell${
        layout.libraryOpen ? "" : " is-library-collapsed"
      }${session && inspectorOpen ? " has-right-panel" : ""}`}
      style={
        session && inspectorOpen
          ? ({
              "--right-panel-width": `${layout.rightPanelWidth}px`,
            } as React.CSSProperties)
          : undefined
      }
      {...dropZone.rootProps}
    >
      <input
        ref={library.inputRef}
        type="file"
        accept=".replay"
        multiple
        hidden
        onChange={(event) => {
          library.addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />

      <ReplayLibrary
        items={library.items}
        selectedId={selectedId}
        folderSupported={library.folderSupported}
        onOpenFolder={() => void library.openFolder()}
        onOpenFiles={library.openFiles}
        onSelect={selectReplay}
        onRename={library.renameReplay}
        onRemove={library.removeReplay}
        preloadStates={preloadStates}
        collapsed={!layout.libraryOpen}
      />

      {session ? (
        <button
          type="button"
          className="library-dock-toggle"
          aria-label={
            layout.libraryOpen ? "Hide replay library" : "Show replay library"
          }
          aria-expanded={layout.libraryOpen}
          aria-controls="replay-library"
          onClick={layout.toggleLibrary}
        >
          <span aria-hidden="true">{layout.libraryOpen ? "‹" : "›"}</span>
          <strong>REPLAYS</strong>
          <small>ESC</small>
        </button>
      ) : null}

      <main className="viewer-column">
        <ViewerHeader quality={quality} onQualityChange={changeQuality} />
        <ViewerStage
          viewportRef={viewportRef}
          stageRef={stageRef}
          selectedId={selectedId}
          session={session}
          loadState={loadState}
          dragging={dropZone.dragging}
          analysisOpen={layout.inspector === "analysis"}
          lastFolderName={library.lastFolderName}
          controls={controls}
          breakpoints={breakpoints}
          onOpenFiles={library.openFiles}
          onReopenFolder={() => void library.reopenLastFolder()}
          onRetry={retrySelectedReplay}
        />
      </main>

      {session ? (
        <RightInspector
          panel={layout.inspector}
          session={session}
          breakpoints={breakpoints}
          activeReviewId={controls.guidedReview?.id ?? null}
          onResizeStart={layout.handleResizeStart}
          onToggleAnalysis={layout.toggleAnalysis}
          onToggleBreakpoints={layout.toggleBreakpoints}
          onClose={layout.closeInspector}
          onAddBreakpoint={addBreakpointAtCurrentTime}
          onRemoveBreakpoint={removeBreakpoint}
          onSeek={controls.seekReplay}
          onGuidedReview={controls.startGuidedReview}
          onAnalysisOverlay={controls.setAnalysisOverlay}
        />
      ) : null}
    </div>
  );
}
