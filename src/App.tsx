import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { CameraPlugin } from "@rlrml/player";
import { BroadcastHud } from "./components/BroadcastHud";
import { BreakpointsPanel } from "./components/BreakpointsPanel";
import { TabScoreboard } from "./components/TabScoreboard";
import { PlaybackControls } from "./components/PlaybackControls";
import { QualitySelector } from "./components/QualitySelector";
import { TelestratorOverlay } from "./components/TelestratorOverlay";
import { INVALIDATE_RENDER_EVENT } from "./lib/playerPerformance";
import { ReplayLibrary } from "./components/ReplayLibrary";
import { EmptyStage, ErrorStage, LoadingStage } from "./components/StageStates";
import { FileIcon } from "./components/Icons";
import { useReplaySession } from "./hooks/useReplaySession";
import {
  isReplayFile,
  mergeReplayItems,
  replayItemFromFile,
  replayItemFromHandle,
} from "./lib/replays";
import type { CameraMode, RenderQuality, ReplayListItem } from "./types";
import { DEFAULT_ADVANCED_RENDER_SETTINGS } from "./lib/renderSettings";
import type {
  AnalysisOverlayOptions,
  AnalysisOverlayPlugin,
} from "./lib/analysisOverlay";
import { directorCueAtTime } from "./lib/automaticDirector";
import type { GuidedReviewRequest } from "./components/GuidedReview";
import {
  getLastFolderHandle,
  saveLastFolderHandle,
} from "./lib/handleStore";
import { chooseReplayOwnerPlayerId } from "./lib/livePlay";
import { useReplayBreakpoints } from "./hooks/useReplayBreakpoints";
import type { ReplayAudioPlugin } from "./lib/replayAudio";

// Analysis pulls in TacticalMap, TacticalTimeline, PostMatchReportPanel and
// GuidedReview (~1300 lines combined) but most sessions never open it — keep
// it out of the initial bundle and fetch it only when the tab is opened.
const ReplayAnalysisPanel = lazy(() =>
  import("./components/ReplayAnalysisPanel").then((module) => ({
    default: module.ReplayAnalysisPanel,
  })),
);

const QUALITY_STORAGE_KEY = "replay-cast-render-quality";
const RIGHT_PANEL_WIDTH_KEY = "replay-cast-right-panel-width";
const RIGHT_PANEL_MIN_WIDTH = 360;
const RIGHT_PANEL_MAX_WIDTH = 920;

function initialRightPanelWidth(): number {
  try {
    const stored = Number(localStorage.getItem(RIGHT_PANEL_WIDTH_KEY));
    return Number.isFinite(stored) && stored > 0
      ? Math.min(RIGHT_PANEL_MAX_WIDTH, Math.max(RIGHT_PANEL_MIN_WIDTH, stored))
      : 420;
  } catch {
    return 420;
  }
}

interface ActiveGuidedReview extends GuidedReviewRequest {
  status: "playing" | "complete";
}

function initialRenderQuality(): RenderQuality {
  try {
    const stored = localStorage.getItem(QUALITY_STORAGE_KEY);
    return stored === "max" ||
      stored === "extreme" ||
      stored === "fluid" ||
      stored === "auto"
      ? stored
      : "auto";
  } catch {
    return "auto";
  }
}

function getCameraPlugin(
  player: NonNullable<ReturnType<typeof useReplaySession>["player"]["current"]>,
): CameraPlugin | null {
  return (player.getPlugins().find((plugin) => plugin.id === "camera") ??
    null) as CameraPlugin | null;
}

export function App() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const directorCueRef = useRef("");
  const initializedFollowReplayRef = useRef<object | null>(null);
  const [items, setItems] = useState<ReplayListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>("follow");
  const [ballCam, setBallCam] = useState<boolean | null>(null);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [breakpointsOpen, setBreakpointsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [rightPanelWidth, setRightPanelWidth] = useState(initialRightPanelWidth);
  const rightPanelResizeRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const [drawingActive, setDrawingActive] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [directorEnabled, setDirectorEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [directorLabel, setDirectorLabel] = useState("Wide shot");
  const [directorTeam, setDirectorTeam] = useState<0 | 1 | null>(null);
  const [guidedReview, setGuidedReview] =
    useState<ActiveGuidedReview | null>(null);
  const [renderQuality, setRenderQuality] =
    useState<RenderQuality>(initialRenderQuality);
  const [lastFolderName, setLastFolderName] = useState<string | null>(null);
  const {
    loadState,
    session,
    player,
    loadReplay,
    clear,
    preloadReplay,
    preloadStates,
  } = useReplaySession(
    viewportRef,
    renderQuality,
    DEFAULT_ADVANCED_RENDER_SETTINGS,
  );

  const folderSupported = typeof window.showDirectoryPicker === "function";
  const isBusy = ["reading", "loading-engine", "parsing", "mounting"].includes(
    loadState.status,
  );
  const hasSession = Boolean(session);
  const {
    breakpoints,
    addBreakpoint,
    removeBreakpoint,
  } = useReplayBreakpoints(
    selectedId,
    session?.snapshot.duration ?? 0,
  );

  const addBreakpointAtCurrentTime = useCallback(
    (label = "") => {
      if (!session) return;
      addBreakpoint(session.snapshot.currentTime, label);
    },
    [addBreakpoint, session],
  );

  useEffect(() => {
    const audio = session?.player
      .getPlugins()
      .find(
        (plugin) => plugin.id === "replay-audio",
      ) as ReplayAudioPlugin | undefined;
    audio?.setEnabled(soundEnabled);
  }, [session?.player, soundEnabled]);

  const selectReplay = useCallback(
    (item: ReplayListItem) => {
      setSelectedId(item.id);
      setCameraMode("follow");
      setBallCam(null);
      setAnalysisOpen(false);
      setBreakpointsOpen(false);
      setDirectorEnabled(false);
      setDirectorLabel("Wide shot");
      setDirectorTeam(null);
      directorCueRef.current = "";
      setGuidedReview(null);
      setDrawingActive(false);
      setScoreboardOpen(false);
      void loadReplay(item);
    },
    [loadReplay],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      const replayFiles = files.filter(isReplayFile);
      if (!replayFiles.length) return;
      const incoming = replayFiles.map(replayItemFromFile);
      setItems((current) => mergeReplayItems(current, incoming));
      selectReplay(incoming[0]);
    },
    [selectReplay],
  );

  const loadFolderContents = useCallback(
    async (directory: FileSystemDirectoryHandle) => {
      const discovered: ReplayListItem[] = [];
      for await (const [, handle] of directory.entries()) {
        if (handle.kind !== "file") continue;
        const item = await replayItemFromHandle(handle as FileSystemFileHandle);
        if (item) discovered.push(item);
      }
      startTransition(() => {
        setItems((current) => mergeReplayItems(current, discovered));
      });
      if (discovered.length) {
        const newest = [...discovered].sort(
          (a, b) => b.lastModified - a.lastModified,
        )[0];
        selectReplay(newest);
      }
    },
    [selectReplay],
  );

  const openFolder = useCallback(async () => {
    if (!window.showDirectoryPicker) {
      inputRef.current?.click();
      return;
    }
    try {
      const directory = await window.showDirectoryPicker({
        id: "rocket-league-replays",
        mode: "read",
      });
      await loadFolderContents(directory);
      setLastFolderName(directory.name);
      void saveLastFolderHandle(directory);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not open the folder", error);
    }
  }, [loadFolderContents]);
  const openFiles = useCallback(() => inputRef.current?.click(), []);
  const requestOpenFolder = useCallback(() => void openFolder(), [openFolder]);

  const reopenLastFolder = useCallback(async () => {
    const stored = await getLastFolderHandle();
    if (!stored) return;
    try {
      const permission = stored.handle.queryPermission
        ? await stored.handle.queryPermission({ mode: "read" })
        : "granted";
      const granted =
        permission === "granted" ||
        (stored.handle.requestPermission
          ? (await stored.handle.requestPermission({ mode: "read" })) ===
            "granted"
          : false);
      if (!granted) return;
      await loadFolderContents(stored.handle);
      setLastFolderName(stored.handle.name);
    } catch (error) {
      console.error("Could not reopen the last folder", error);
    }
  }, [loadFolderContents]);

  useEffect(() => {
    let cancelled = false;
    void getLastFolderHandle().then((stored) => {
      if (!cancelled && stored) setLastFolderName(stored.name);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const toggleLibrary = useCallback(
    () => setLibraryOpen((current) => !current),
    [],
  );

  const handleRightPanelResizeMove = useCallback((event: PointerEvent) => {
    const drag = rightPanelResizeRef.current;
    if (!drag) return;
    // The handle sits on the panel's left edge, so dragging left (negative
    // clientX delta) should grow it, not shrink it.
    const next = drag.startWidth + (drag.startX - event.clientX);
    setRightPanelWidth(
      Math.min(RIGHT_PANEL_MAX_WIDTH, Math.max(RIGHT_PANEL_MIN_WIDTH, next)),
    );
  }, []);

  const handleRightPanelResizeEnd = useCallback(() => {
    rightPanelResizeRef.current = null;
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    window.removeEventListener("pointermove", handleRightPanelResizeMove);
    window.removeEventListener("pointerup", handleRightPanelResizeEnd);
    setRightPanelWidth((current) => {
      try {
        localStorage.setItem(RIGHT_PANEL_WIDTH_KEY, String(current));
      } catch {
        // Non-fatal: the width just won't persist across reloads.
      }
      return current;
    });
  }, [handleRightPanelResizeMove]);

  const handleRightPanelResizeStart = useCallback(
    (event: React.PointerEvent) => {
      event.preventDefault();
      rightPanelResizeRef.current = {
        startX: event.clientX,
        startWidth: rightPanelWidth,
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", handleRightPanelResizeMove);
      window.addEventListener("pointerup", handleRightPanelResizeEnd);
    },
    [handleRightPanelResizeMove, handleRightPanelResizeEnd, rightPanelWidth],
  );

  const removeReplay = useCallback(
    (id: string) => {
      setItems((current) => current.filter((item) => item.id !== id));
      if (id === selectedId) {
        setSelectedId(null);
        clear();
      }
    },
    [clear, selectedId],
  );

  useEffect(() => {
    if (!session || loadState.status !== "ready" || !selectedId) return;
    const selectedIndex = items.findIndex((item) => item.id === selectedId);
    const nextReplay = items[selectedIndex + 1];
    if (nextReplay) void preloadReplay(nextReplay);
  }, [items, loadState.status, preloadReplay, selectedId, session]);

  useEffect(() => {
    if (loadState.status === "ready" && selectedId) {
      setLibraryOpen(false);
    } else if (loadState.status === "idle" && !selectedId) {
      setLibraryOpen(true);
    }
  }, [loadState.status, selectedId]);

  useEffect(() => {
    if (hasSession) return;
    setGuidedReview(null);
    setDirectorEnabled(false);
    directorCueRef.current = "";
  }, [hasSession]);

  const wakeHud = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || !hasSession) return;
    stage.classList.remove("is-hud-idle");
    if (hudTimerRef.current) globalThis.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = globalThis.setTimeout(() => {
      if (!stage.matches(":focus-within")) stage.classList.add("is-hud-idle");
    }, 2800);
  }, [hasSession]);

  useEffect(() => {
    if (!hasSession) return;
    wakeHud();
    const stage = stageRef.current;
    if (!stage) return;
    const onActivity = () => wakeHud();
    stage.addEventListener("pointermove", onActivity, { passive: true });
    stage.addEventListener("pointerdown", onActivity, { passive: true });
    stage.addEventListener("focusin", onActivity);
    return () => {
      stage.removeEventListener("pointermove", onActivity);
      stage.removeEventListener("pointerdown", onActivity);
      stage.removeEventListener("focusin", onActivity);
      if (hudTimerRef.current) globalThis.clearTimeout(hudTimerRef.current);
      hudTimerRef.current = null;
      stage.classList.remove("is-hud-idle");
    };
  }, [hasSession, wakeHud]);

  const applyFollowPlayer = useCallback(
    (id: string | null) => {
      const current = player.current;
      if (!current || !session) return;
      const plugin = getCameraPlugin(current);
      const track = session.replay.players.find(
        (candidate) => candidate.id === id,
      );
      if (!track) {
        plugin?.release();
        current.setAttachedPlayer(null);
        current.setCameraViewMode("free");
        setCameraMode("orbit");
        return;
      }
      // Clear every previous override so the plugin resolves the complete
      // recorded preset, including FOV, stiffness and replay Ball Cam.
      plugin?.setCameraSettings(null);
      plugin?.setDistanceScale(1);
      plugin?.setBallCam(null);
      plugin?.follow(track.name);
      current.setCustomCameraSettings(null);
      current.setCameraDistanceScale(1);
      current.setBallCamEnabled(null);
      current.setAttachedPlayer(track.id);
      current.setCameraViewMode("follow");
      setBallCam(null);
      setCameraMode("follow");
    },
    [player, session],
  );

  useEffect(() => {
    if (!session || loadState.status !== "ready") return;
    if (initializedFollowReplayRef.current === session.replay) return;
    initializedFollowReplayRef.current = session.replay;
    const kickoffPlayerId =
      chooseReplayOwnerPlayerId(
        session.analysis,
        session.metadata.ownerPlayerName,
      ) ??
      session.replay.players[0]?.id ??
      null;
    applyFollowPlayer(kickoffPlayerId);
  }, [applyFollowPlayer, loadState.status, session]);

  const applyCameraMode = useCallback(
    (mode: CameraMode) => {
      const current = player.current;
      if (!current || !session) return;
      if (mode === "follow") {
        applyFollowPlayer(
          current.getSnapshot().attachedPlayerId ??
            session.replay.players[0]?.id ??
            null,
        );
        return;
      }
      getCameraPlugin(current)?.setMode(mode);
      current.setAttachedPlayer(null);
      current.setCameraViewMode("free");
      setCameraMode(mode);
    },
    [applyFollowPlayer, player, session],
  );

  const followPlayer = useCallback(
    (id: string | null) => {
      setDirectorEnabled(false);
      directorCueRef.current = "";
      applyFollowPlayer(id);
    },
    [applyFollowPlayer],
  );

  const changeCameraMode = useCallback(
    (mode: CameraMode) => {
      setDirectorEnabled(false);
      directorCueRef.current = "";
      applyCameraMode(mode);
    },
    [applyCameraMode],
  );

  const changeBallCam = useCallback((value: boolean | null) => {
    setDirectorEnabled(false);
    directorCueRef.current = "";
    setBallCam(value);
  }, []);

  const toggleDirector = useCallback(() => {
    setDirectorEnabled((current) => {
      directorCueRef.current = "";
      return !current;
    });
  }, []);

  useEffect(() => {
    if (!directorEnabled || !session) return;
    const cue = directorCueAtTime(
      session.tactical,
      session.snapshot.currentTime,
    );
    if (cue.id === directorCueRef.current) return;
    directorCueRef.current = cue.id;
    setDirectorLabel(cue.label);
    setDirectorTeam(cue.team);
    if (cue.mode === "follow" && cue.playerId) {
      applyFollowPlayer(cue.playerId);
    } else {
      applyCameraMode("ballOrbit");
    }
  }, [
    applyCameraMode,
    applyFollowPlayer,
    directorEnabled,
    session?.snapshot.currentTime,
    session?.tactical,
  ]);

  const startGuidedReview = useCallback(
    (request: GuidedReviewRequest) => {
      const current = player.current;
      if (!current) return;
      setGuidedReview({ ...request, status: "playing" });
      if (request.playerId) {
        directorCueRef.current = "";
        setDirectorEnabled(true);
      } else {
        setDirectorEnabled(false);
        applyCameraMode("ballOrbit");
      }
      current.setPlaybackRate(request.speed);
      current.seek(request.start);
      current.play();
      wakeHud();
    },
    [applyCameraMode, player, wakeHud],
  );

  const stopGuidedReview = useCallback(() => {
    const current = player.current;
    current?.pause();
    current?.setPlaybackRate(1);
    setGuidedReview(null);
    setDirectorEnabled(false);
    directorCueRef.current = "";
  }, [player]);

  useEffect(() => {
    if (
      !guidedReview ||
      guidedReview.status !== "playing" ||
      !session ||
      session.snapshot.currentTime < guidedReview.end
    ) {
      return;
    }
    if (guidedReview.loop) {
      session.player.seek(guidedReview.start);
      session.player.play();
    } else {
      session.player.pause();
      setGuidedReview((current) =>
        current ? { ...current, status: "complete" } : null,
      );
    }
  }, [guidedReview, session]);

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  }, []);

  const seekReplay = useCallback(
    (time: number) => player.current?.seek(time),
    [player],
  );
  const setAnalysisOverlay = useCallback(
    (visible: boolean, options: AnalysisOverlayOptions) => {
      const plugin = player.current
        ?.getPlugins()
        .find(
          (candidate) => candidate.id === "analysis-overlay",
        ) as AnalysisOverlayPlugin | undefined;
      plugin?.setOptions(options);
      plugin?.setVisible(visible);
      viewportRef.current?.dispatchEvent(new Event(INVALIDATE_RENDER_EVENT));
    },
    [player],
  );

  useEffect(() => {
    if (!session) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Tab") {
        event.preventDefault();
        if (!event.repeat) setScoreboardOpen(true);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "SELECT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.code === "Escape") {
        if (document.fullscreenElement) return;
        event.preventDefault();
        if (drawingActive) {
          setDrawingActive(false);
          return;
        }
        toggleLibrary();
      } else if (event.code === "Space") {
        event.preventDefault();
        session.player.togglePlayback();
      } else if (event.code === "ArrowLeft") {
        session.player.seek(session.player.getSnapshot().currentTime - 5);
      } else if (event.code === "ArrowRight") {
        session.player.seek(session.player.getSnapshot().currentTime + 5);
      } else if (event.key.toLowerCase() === "b") {
        setDirectorEnabled(false);
        directorCueRef.current = "";
        const next = ballCam === null ? true : ballCam ? false : null;
        getCameraPlugin(session.player)?.setBallCam(next);
        session.player.setBallCamEnabled(next);
        setBallCam(next);
      } else if (event.key.toLowerCase() === "f") {
        void toggleFullscreen();
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        addBreakpointAtCurrentTime();
        setAnalysisOpen(false);
        setBreakpointsOpen(true);
      } else if (event.key.toLowerCase() === "d" && cameraMode !== "free") {
        // In free camera, D strafes right (WASD flight, handled by the
        // player engine itself) — the director shortcut would otherwise
        // fire on every strafe press.
        toggleDirector();
      } else if (event.key === "1") {
        changeCameraMode("orbit");
      } else if (event.key === "2") {
        changeCameraMode("ballOrbit");
      } else if (event.key === "3") {
        changeCameraMode("follow");
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Tab") {
        event.preventDefault();
        setScoreboardOpen(false);
      }
    };
    const onBlur = () => setScoreboardOpen(false);
    const onVisibilityChange = () => {
      if (document.hidden) setScoreboardOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    ballCam,
    addBreakpointAtCurrentTime,
    cameraMode,
    changeCameraMode,
    drawingActive,
    session,
    toggleFullscreen,
    toggleLibrary,
    toggleDirector,
  ]);

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    addFiles([...event.dataTransfer.files]);
  }

  return (
    <div
      className={`app-shell${libraryOpen ? "" : " is-library-collapsed"}${
        session && (analysisOpen || breakpointsOpen) ? " has-right-panel" : ""
      }`}
      style={
        session && (analysisOpen || breakpointsOpen)
          ? ({
              "--right-panel-width": `${rightPanelWidth}px`,
            } as React.CSSProperties)
          : undefined
      }
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepthRef.current += 1;
        setDragging(true);
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepthRef.current -= 1;
        if (dragDepthRef.current <= 0) setDragging(false);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".replay"
        multiple
        hidden
        onChange={(event) => {
          addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />

      <ReplayLibrary
        items={items}
        selectedId={selectedId}
        folderSupported={folderSupported}
        onOpenFolder={requestOpenFolder}
        onOpenFiles={openFiles}
        onSelect={selectReplay}
        onRemove={removeReplay}
        preloadStates={preloadStates}
        collapsed={!libraryOpen}
      />

      {session ? (
        <button
          type="button"
          className="library-dock-toggle"
          aria-label={
            libraryOpen ? "Hide replay library" : "Show replay library"
          }
          aria-expanded={libraryOpen}
          aria-controls="replay-library"
          onClick={toggleLibrary}
        >
          <span aria-hidden="true">{libraryOpen ? "‹" : "›"}</span>
          <strong>REPLAYS</strong>
          <small>ESC</small>
        </button>
      ) : null}

      <main className="viewer-column">
        <header className="top-bar">
          <QualitySelector
            value={renderQuality}
            onChange={(quality) => {
              try {
                localStorage.setItem(QUALITY_STORAGE_KEY, quality);
              } catch {
                // The preference remains active for this tab in private mode.
              }
              setRenderQuality(quality);
            }}
          />
          <div className="top-bar__actions">
            <div className="top-bar__shortcuts">
              <span>
                <kbd>SPACE</kbd> Play
              </span>
              <span>
                <kbd>TAB</kbd> Scoreboard
              </span>
              <span>
                <kbd>B</kbd> Ball cam
              </span>
              <span>
                <kbd>F</kbd> Fullscreen
              </span>
              <span>
                <kbd>M</kbd> Breakpoint
              </span>
              <span>
                <kbd>ESC</kbd> Panel
              </span>
            </div>
          </div>
        </header>

        <section
          className={`viewer-stage${dragging ? " is-dragging" : ""}${
            analysisOpen ? " is-analysis-open" : ""
          }${scoreboardOpen ? " is-scoreboard-open" : ""}`}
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
              onOpenFiles={() => inputRef.current?.click()}
              lastFolderName={lastFolderName}
              onReopenFolder={reopenLastFolder}
            />
          ) : null}

          {isBusy ? <LoadingStage loadState={loadState} /> : null}

          {loadState.status === "error" && loadState.error ? (
            <ErrorStage
              message={loadState.error}
              onRetry={() => inputRef.current?.click()}
            />
          ) : null}

          {session ? (
            <>
              <BroadcastHud
                replay={session.replay}
                snapshot={session.snapshot}
                metadata={session.metadata}
              />
              <TelestratorOverlay key={selectedId} active={drawingActive} />
              {scoreboardOpen ? (
                <TabScoreboard
                  replay={session.replay}
                  player={session.player}
                  tactical={session.tactical}
                  currentTime={session.snapshot.currentTime}
                />
              ) : null}
              {cameraMode === "free" ? (
                <div
                  className="camera-readout"
                  aria-label="Free camera controls"
                >
                  <div>
                    <small>FREE CAMERA</small>
                    <strong>WASD · CTRL ↑ · SHIFT ↓ · LMB LOOK</strong>
                  </div>
                </div>
              ) : null}
              {directorEnabled ? (
                <div
                  className={`director-readout${
                    directorTeam === 1
                      ? " is-orange"
                      : directorTeam === 0
                        ? " is-blue"
                        : ""
                  }`}
                  aria-label="Automatic director active"
                >
                  <i />
                  <span>
                    <small>AUTO DIRECTOR · D</small>
                    <strong>{directorLabel}</strong>
                  </span>
                </div>
              ) : null}
              {guidedReview ? (
                <div
                  className={`guided-review-readout${
                    guidedReview.status === "complete" ? " is-complete" : ""
                  }`}
                  aria-label="Guided review active"
                >
                  <span>
                    <small>
                      {guidedReview.status === "complete"
                        ? "REVIEW COMPLETE"
                        : guidedReview.loop
                          ? "REVIEW · LOOP"
                          : "REVIEW IN PROGRESS"}
                    </small>
                    <strong>{guidedReview.label}</strong>
                    <time>
                      {guidedReview.speed}× ·{" "}
                      {Math.min(
                        100,
                        Math.max(
                          0,
                          Math.round(
                          ((session.snapshot.currentTime -
                            guidedReview.start) /
                            Math.max(
                              0.01,
                              guidedReview.end - guidedReview.start,
                            )) *
                            100,
                          ),
                        ),
                      )}
                      %
                    </time>
                  </span>
                  <button onClick={stopGuidedReview}>STOP</button>
                </div>
              ) : null}
              <PlaybackControls
                player={session.player}
                replay={session.replay}
                snapshot={session.snapshot}
                cameraMode={cameraMode}
                onCameraMode={changeCameraMode}
                onFollowPlayer={followPlayer}
                directorEnabled={directorEnabled}
                onDirector={toggleDirector}
                drawingActive={drawingActive}
                onToggleDrawing={() => setDrawingActive((current) => !current)}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((current) => !current)}
                onFullscreen={() => void toggleFullscreen()}
                breakpoints={breakpoints}
                onSeekBreakpoint={seekReplay}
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
      </main>

      {session ? (
        <aside
          className={`right-panel${
            analysisOpen || breakpointsOpen ? "" : " is-collapsed"
          }`}
          aria-label="Analysis and breakpoints sidebar"
        >
          {analysisOpen || breakpointsOpen ? (
            <div
              className="right-panel__resize-handle"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              onPointerDown={handleRightPanelResizeStart}
            />
          ) : null}
          <nav className="right-panel__tabs">
            <button
              type="button"
              className={analysisOpen ? "is-active" : ""}
              aria-pressed={analysisOpen}
              onClick={() => {
                setBreakpointsOpen(false);
                setAnalysisOpen((current) => !current);
              }}
            >
              ANALYSIS
            </button>
            <button
              type="button"
              className={breakpointsOpen ? "is-active" : ""}
              aria-pressed={breakpointsOpen}
              onClick={() => {
                setAnalysisOpen(false);
                setBreakpointsOpen((current) => !current);
              }}
            >
              BREAKPOINTS
            </button>
            {analysisOpen || breakpointsOpen ? (
              <button
                type="button"
                className="right-panel__close"
                aria-label="Close sidebar"
                onClick={() => {
                  setAnalysisOpen(false);
                  setBreakpointsOpen(false);
                }}
              >
                ×
              </button>
            ) : null}
          </nav>
          <div className="right-panel__body">
            {breakpointsOpen ? (
              <BreakpointsPanel
                breakpoints={breakpoints}
                currentTime={session.snapshot.currentTime}
                duration={session.snapshot.duration}
                onAdd={addBreakpointAtCurrentTime}
                onSeek={seekReplay}
                onRemove={removeBreakpoint}
              />
            ) : null}
            {analysisOpen && session ? (
              <Suspense fallback={null}>
                <ReplayAnalysisPanel
                  replay={session.replay}
                  roster={session.player.adapter.playerList}
                  currentTime={session.snapshot.currentTime}
                  analysis={session.analysis}
                  tactical={session.tactical}
                  report={session.report}
                  rotations={session.rotations}
                  activeReviewId={guidedReview?.id ?? null}
                  onGuidedReview={startGuidedReview}
                  onAnalysisOverlay={setAnalysisOverlay}
                  onSeek={seekReplay}
                />
              </Suspense>
            ) : null}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
