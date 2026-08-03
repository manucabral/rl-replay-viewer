import { useCallback, useEffect, useRef, useState } from "react";
import type { CameraPlugin, ReplayPlayer } from "@rlrml/player";
import type { GuidedReviewRequest } from "../../components/GuidedReview";
import type {
  AnalysisOverlayOptions,
  AnalysisOverlayPlugin,
} from "../../lib/analysisOverlay";
import { directorCueAtTime } from "../../lib/automaticDirector";
import { chooseReplayOwnerPlayerId } from "../../lib/livePlay";
import type { ReplayAudioPlugin } from "../../lib/replayAudio";
import { INVALIDATE_RENDER_EVENT } from "../../lib/renderInvalidation";
import type {
  CameraMode,
  ReplayLoadStatus,
  ReplaySession,
} from "../../types";

interface ActiveGuidedReview extends GuidedReviewRequest {
  status: "playing" | "complete";
}

interface UseViewerControlsOptions {
  viewportRef: React.RefObject<HTMLDivElement | null>;
  stageRef: React.RefObject<HTMLElement | null>;
  session: ReplaySession | null;
  playerRef: React.RefObject<ReplayPlayer | null>;
  loadStatus: ReplayLoadStatus;
  wakeHud: () => void;
  toggleLibrary: () => void;
  openBreakpoints: () => void;
  addBreakpointAtCurrentTime: (label?: string) => void;
}

function getCameraPlugin(player: ReplayPlayer): CameraPlugin | null {
  return (player.getPlugins().find((plugin) => plugin.id === "camera") ??
    null) as CameraPlugin | null;
}

export function useViewerControls({
  viewportRef,
  stageRef,
  session,
  playerRef,
  loadStatus,
  wakeHud,
  toggleLibrary,
  openBreakpoints,
  addBreakpointAtCurrentTime,
}: UseViewerControlsOptions) {
  const [cameraMode, setCameraMode] = useState<CameraMode>("follow");
  const [ballCam, setBallCam] = useState<boolean | null>(null);
  const [drawingActive, setDrawingActive] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [directorEnabled, setDirectorEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [directorLabel, setDirectorLabel] = useState("Wide shot");
  const [directorTeam, setDirectorTeam] = useState<0 | 1 | null>(null);
  const [guidedReview, setGuidedReview] =
    useState<ActiveGuidedReview | null>(null);
  const directorCueRef = useRef("");
  const initializedFollowReplayRef = useRef<object | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const resetForReplay = useCallback(() => {
    setCameraMode("follow");
    setBallCam(null);
    setDirectorEnabled(false);
    setDirectorLabel("Wide shot");
    setDirectorTeam(null);
    directorCueRef.current = "";
    setGuidedReview(null);
    setDrawingActive(false);
    setScoreboardOpen(false);
  }, []);

  useEffect(() => {
    const audio = session?.player
      .getPlugins()
      .find(
        (plugin) => plugin.id === "replay-audio",
      ) as ReplayAudioPlugin | undefined;
    audio?.setEnabled(soundEnabled);
  }, [session?.player, soundEnabled]);

  useEffect(() => {
    if (session) return;
    setGuidedReview(null);
    setDirectorEnabled(false);
    directorCueRef.current = "";
  }, [session]);

  const applyFollowPlayer = useCallback(
    (id: string | null) => {
      const player = playerRef.current;
      const replay = sessionRef.current?.replay;
      if (!player || !replay) return;
      const plugin = getCameraPlugin(player);
      const track = replay.players.find((candidate) => candidate.id === id);
      if (!track) {
        plugin?.release();
        player.setAttachedPlayer(null);
        player.setCameraViewMode("free");
        setCameraMode("orbit");
        return;
      }
      plugin?.setCameraSettings(null);
      plugin?.setDistanceScale(1);
      plugin?.setBallCam(null);
      plugin?.follow(track.name);
      player.setCustomCameraSettings(null);
      player.setCameraDistanceScale(1);
      player.setBallCamEnabled(null);
      player.setAttachedPlayer(track.id);
      player.setCameraViewMode("follow");
      setBallCam(null);
      setCameraMode("follow");
    },
    [playerRef],
  );

  useEffect(() => {
    if (!session || loadStatus !== "ready") return;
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
  }, [applyFollowPlayer, loadStatus, session]);

  const applyCameraMode = useCallback(
    (mode: CameraMode) => {
      const player = playerRef.current;
      const replay = sessionRef.current?.replay;
      if (!player || !replay) return;
      if (mode === "follow") {
        applyFollowPlayer(
          player.getSnapshot().attachedPlayerId ?? replay.players[0]?.id ?? null,
        );
        return;
      }
      getCameraPlugin(player)?.setMode(mode);
      player.setAttachedPlayer(null);
      player.setCameraViewMode("free");
      setCameraMode(mode);
    },
    [applyFollowPlayer, playerRef],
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
    if (cue.mode === "follow" && cue.playerId) applyFollowPlayer(cue.playerId);
    else applyCameraMode("ballOrbit");
  }, [
    applyCameraMode,
    applyFollowPlayer,
    directorEnabled,
    session?.snapshot.currentTime,
    session?.tactical,
  ]);

  const startGuidedReview = useCallback(
    (request: GuidedReviewRequest) => {
      const player = playerRef.current;
      if (!player) return;
      setGuidedReview({ ...request, status: "playing" });
      if (request.playerId) {
        directorCueRef.current = "";
        setDirectorEnabled(true);
      } else {
        setDirectorEnabled(false);
        applyCameraMode("ballOrbit");
      }
      player.setPlaybackRate(request.speed);
      player.seek(request.start);
      player.play();
      wakeHud();
    },
    [applyCameraMode, playerRef, wakeHud],
  );

  const stopGuidedReview = useCallback(() => {
    playerRef.current?.pause();
    playerRef.current?.setPlaybackRate(1);
    setGuidedReview(null);
    setDirectorEnabled(false);
    directorCueRef.current = "";
  }, [playerRef]);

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
  }, [stageRef]);

  const seekReplay = useCallback(
    (time: number) => playerRef.current?.seek(time),
    [playerRef],
  );

  const setAnalysisOverlay = useCallback(
    (visible: boolean, options: AnalysisOverlayOptions) => {
      const plugin = playerRef.current
        ?.getPlugins()
        .find(
          (candidate) => candidate.id === "analysis-overlay",
        ) as AnalysisOverlayPlugin | undefined;
      plugin?.setOptions(options);
      plugin?.setVisible(visible);
      viewportRef.current?.dispatchEvent(new Event(INVALIDATE_RENDER_EVENT));
    },
    [playerRef, viewportRef],
  );

  useEffect(() => {
    if (!session) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;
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
        if (drawingActive) setDrawingActive(false);
        else toggleLibrary();
      } else if (event.code === "Space") {
        event.preventDefault();
        currentSession.player.togglePlayback();
      } else if (event.code === "ArrowLeft") {
        currentSession.player.seek(
          currentSession.player.getSnapshot().currentTime - 5,
        );
      } else if (event.code === "ArrowRight") {
        currentSession.player.seek(
          currentSession.player.getSnapshot().currentTime + 5,
        );
      } else if (event.key.toLowerCase() === "b") {
        setDirectorEnabled(false);
        directorCueRef.current = "";
        const next = ballCam === null ? true : ballCam ? false : null;
        getCameraPlugin(currentSession.player)?.setBallCam(next);
        currentSession.player.setBallCamEnabled(next);
        setBallCam(next);
      } else if (event.key.toLowerCase() === "f") {
        void toggleFullscreen();
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        addBreakpointAtCurrentTime();
        openBreakpoints();
      } else if (event.key.toLowerCase() === "d" && cameraMode !== "free") {
        toggleDirector();
      } else if (event.key === "1") changeCameraMode("orbit");
      else if (event.key === "2") changeCameraMode("ballOrbit");
      else if (event.key === "3") changeCameraMode("follow");
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Tab") {
        event.preventDefault();
        setScoreboardOpen(false);
      }
    };
    const closeScoreboard = () => setScoreboardOpen(false);
    const onVisibilityChange = () => {
      if (document.hidden) closeScoreboard();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", closeScoreboard);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", closeScoreboard);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    addBreakpointAtCurrentTime,
    ballCam,
    cameraMode,
    changeCameraMode,
    drawingActive,
    openBreakpoints,
    session?.player,
    toggleDirector,
    toggleFullscreen,
    toggleLibrary,
  ]);

  return {
    cameraMode,
    drawingActive,
    scoreboardOpen,
    directorEnabled,
    soundEnabled,
    directorLabel,
    directorTeam,
    guidedReview,
    resetForReplay,
    followPlayer,
    changeCameraMode,
    toggleDirector,
    toggleDrawing: () => setDrawingActive((current) => !current),
    toggleSound: () => setSoundEnabled((current) => !current),
    toggleFullscreen,
    seekReplay,
    startGuidedReview,
    stopGuidedReview,
    setAnalysisOverlay,
  };
}

export type ViewerControls = ReturnType<typeof useViewerControls>;
