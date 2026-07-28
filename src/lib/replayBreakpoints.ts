export interface ReplayBreakpoint {
  id: string;
  time: number;
  label: string;
  createdAt: number;
}

interface StoredReplayBreakpoints {
  version: 1;
  breakpoints: ReplayBreakpoint[];
}

const STORAGE_PREFIX = "replay-cast-breakpoints:v1:";

function storageKey(replayId: string) {
  return `${STORAGE_PREFIX}${replayId}`;
}

function isReplayBreakpoint(value: unknown): value is ReplayBreakpoint {
  if (!value || typeof value !== "object") return false;
  const breakpoint = value as Partial<ReplayBreakpoint>;
  return (
    typeof breakpoint.id === "string" &&
    typeof breakpoint.time === "number" &&
    Number.isFinite(breakpoint.time) &&
    breakpoint.time >= 0 &&
    typeof breakpoint.label === "string" &&
    typeof breakpoint.createdAt === "number" &&
    Number.isFinite(breakpoint.createdAt)
  );
}

export function readReplayBreakpoints(replayId: string | null) {
  if (!replayId) return [];
  try {
    const raw = localStorage.getItem(storageKey(replayId));
    if (!raw) return [];
    const stored = JSON.parse(raw) as Partial<StoredReplayBreakpoints>;
    if (stored.version !== 1 || !Array.isArray(stored.breakpoints)) return [];
    return stored.breakpoints
      .filter(isReplayBreakpoint)
      .sort((a, b) => a.time - b.time);
  } catch {
    return [];
  }
}

export function writeReplayBreakpoints(
  replayId: string,
  breakpoints: ReplayBreakpoint[],
) {
  try {
    const stored: StoredReplayBreakpoints = {
      version: 1,
      breakpoints,
    };
    localStorage.setItem(storageKey(replayId), JSON.stringify(stored));
  } catch {
    // Breakpoints still work for the current tab when storage is unavailable.
  }
}

export function createReplayBreakpoint(
  time: number,
  label: string,
  index: number,
): ReplayBreakpoint {
  const createdAt = Date.now();
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `breakpoint-${createdAt}-${Math.random().toString(36).slice(2)}`;
  return {
    id,
    time: Math.max(0, time),
    label: label.trim() || `Breakpoint ${String(index + 1).padStart(2, "0")}`,
    createdAt,
  };
}
