import type {
  PlayerSnapshot,
  ReplayLoadProgress,
  ReplayModel,
  ReplayPlayer,
} from "@rlrml/player";
import type { ReplayAnalysisDataset } from "./lib/binaryMotion";
import type { TacticalAnalysis } from "./lib/tacticalAnalysis";
import type { PostMatchReport } from "./lib/postMatchReport";
import type { RotationAnalysis } from "./lib/rotationAnalysis";

export type ReplayFileSource =
  | {
      kind: "file";
      file: File;
    }
  | {
      kind: "handle";
      handle: FileSystemFileHandle;
    };

export interface ReplayListItem {
  id: string;
  name: string;
  title?: string;
  size: number;
  lastModified: number;
  source: ReplayFileSource;
}

export type ReplayLoadStatus =
  | "idle"
  | "reading"
  | "loading-engine"
  | "parsing"
  | "mounting"
  | "ready"
  | "error";

export interface ReplayLoadState {
  status: ReplayLoadStatus;
  progress: ReplayLoadProgress | null;
  error: string | null;
}

export interface ReplaySession {
  player: ReplayPlayer;
  replay: ReplayModel;
  metadata: ReplayMetadata;
  snapshot: PlayerSnapshot;
  analysis: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  report: PostMatchReport;
  rotations: RotationAnalysis;
  loadMetrics: ReplayLoadMetrics;
}

export interface ReplayLoadMetrics {
  startedAt: number;
  source: "cache" | "worker" | "preload";
  fileBytes: number;
  motionBytes: number;
  readingMs: number;
  cacheMs: number;
  parsingMs: number;
  runtimeImportMs: number;
  preparingMs: number;
  mountingMs: number;
  totalMs: number;
  heapDeltaBytes: number | null;
}

export interface ReplayMetadata {
  title: string;
  map: string;
  mode: string;
  date: string;
  season: string | null;
  ownerPlayerName: string | null;
}

export type CameraMode = "orbit" | "free" | "ballOrbit" | "follow";
export type RenderQuality = "auto" | "extreme" | "fluid" | "max";

export interface AdvancedRenderSettings {
  dprCap: number;
  shadows: "auto" | "on" | "off";
  materials: "auto" | "high" | "medium" | "low" | "extreme";
  stadium: "auto" | "full" | "reduced" | "minimal";
  nameTags: boolean;
  boostTrails: boolean;
  /** Lets Max/Auto climb to 60 FPS when measured frame cost leaves headroom. */
  highFrameRate: boolean;
}

export interface ViewerPreferences {
  cameraMode: CameraMode;
  playbackRate: number;
  attachedPlayerId: string | null;
  ballCam: boolean | null;
  skipKickoffs: boolean;
  skipGoalTransitions: boolean;
  effects: boolean;
}
