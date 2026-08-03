import type {
  PlaybackFrame,
  ReplayModel,
  ReplayTimelineEvent,
} from "@rlrml/player";
import type { ReplayListItem } from "../types";

const REPLAY_EXTENSION = /\.replay$/i;
const MAX_REPLAY_BYTES = 100 * 1024 * 1024;

export function isReplayFile(file: Pick<File, "name" | "size">): boolean {
  return REPLAY_EXTENSION.test(file.name) && file.size > 0 && file.size <= MAX_REPLAY_BYTES;
}

export function assertReplayFile(file: Pick<File, "name" | "size">): void {
  if (!REPLAY_EXTENSION.test(file.name)) {
    throw new Error("Choose a file with a .replay extension.");
  }
  if (file.size <= 0) {
    throw new Error("The file is empty.");
  }
  if (file.size > MAX_REPLAY_BYTES) {
    throw new Error("The replay exceeds the local 100 MB limit.");
  }
}

export function replayItemFromFile(file: File): ReplayListItem {
  return {
    id: `${file.name}:${file.size}:${file.lastModified}`,
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    source: { kind: "file", file },
  };
}

export async function replayItemFromHandle(
  handle: FileSystemFileHandle,
): Promise<ReplayListItem | null> {
  const file = await handle.getFile();
  if (!isReplayFile(file)) return null;
  return {
    id: `${handle.name}:${file.size}:${file.lastModified}`,
    name: handle.name,
    size: file.size,
    lastModified: file.lastModified,
    source: { kind: "handle", handle },
  };
}

export async function getReplayFile(item: ReplayListItem): Promise<File> {
  return item.source.kind === "file"
    ? item.source.file
    : item.source.handle.getFile();
}

export function mergeReplayItems(
  current: ReplayListItem[],
  incoming: ReplayListItem[],
): ReplayListItem[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    const existing = byId.get(item.id);
    byId.set(item.id, {
      ...item,
      title: item.title ?? existing?.title,
    });
  }
  return [...byId.values()].sort((a, b) => b.lastModified - a.lastModified);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
}

export function formatDuration(seconds: number, showTenths = false): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const base = `${minutes}:${wholeSeconds.toString().padStart(2, "0")}`;
  return showTenths ? `${base}.${Math.floor((safe % 1) * 10)}` : base;
}

export function formatReplayDate(timestamp: number): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function findFrameAtTime(
  frames: PlaybackFrame[],
  time: number,
): PlaybackFrame | null {
  if (frames.length === 0) return null;
  let low = 0;
  let high = frames.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (frames[middle].time <= time) low = middle + 1;
    else high = middle - 1;
  }
  return frames[Math.max(0, high)] ?? null;
}

export function getScoreAtTime(
  events: ReplayTimelineEvent[],
  time: number,
): [number, number] {
  let blue = 0;
  let orange = 0;
  for (const event of events) {
    if (event.time > time) break;
    if (event.kind !== "goal") continue;
    if (event.isTeamZero) blue += 1;
    else orange += 1;
  }
  return [blue, orange];
}

export function getReplayClock(replay: ReplayModel, time: number): {
  label: string;
  overtime: boolean;
} {
  const frame = findFrameAtTime(replay.frames, time);
  if (!frame) return { label: "0:00", overtime: false };
  const overtime = frame.secondsRemaining <= 0;
  if (overtime) {
    const overtimeStart = replay.frames.find((candidate) => candidate.secondsRemaining <= 0);
    const elapsed = overtimeStart ? Math.max(0, time - overtimeStart.time) : 0;
    return { label: `+${formatDuration(elapsed)}`, overtime: true };
  }
  return { label: formatDuration(frame.secondsRemaining), overtime: false };
}

export function eventKindLabel(kind: string): string {
  const labels: Record<string, string> = {
    goal: "Goal",
    shot: "Shot",
    save: "Save",
    assist: "Assist",
    demo: "Demolition",
    bookmark: "Bookmark",
    turnover: "Turnover",
    pass: "Pass",
    challenge: "Challenge",
    center: "Center",
    double_commit: "Double commit",
  };
  return labels[kind] ?? kind;
}

export function progressPercent(progress: {
  progress?: number;
  processedFrames?: number;
  totalFrames?: number;
} | null): number {
  if (!progress) return 0;
  if (typeof progress.progress === "number") {
    return Math.max(0, Math.min(100, progress.progress * 100));
  }
  if (progress.processedFrames && progress.totalFrames) {
    return Math.max(
      0,
      Math.min(100, (progress.processedFrames / progress.totalFrames) * 100),
    );
  }
  return 0;
}

export function progressLabel(stage: string | undefined): string {
  switch (stage) {
    case "validating":
      return "Validating replay";
    case "processing":
      return "Decoding frames";
    case "normalizing":
      return "Preparing the pitch";
    case "decoding-replay":
      return "Building the broadcast";
    default:
      return "Processing replay";
  }
}
