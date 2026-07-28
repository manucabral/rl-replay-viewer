import { useCallback, useEffect, useState } from "react";
import {
  createReplayBreakpoint,
  readReplayBreakpoints,
  writeReplayBreakpoints,
  type ReplayBreakpoint,
} from "../lib/replayBreakpoints";

export function useReplayBreakpoints(
  replayId: string | null,
  duration: number,
) {
  const [breakpoints, setBreakpoints] = useState<ReplayBreakpoint[]>(() =>
    readReplayBreakpoints(replayId),
  );

  useEffect(() => {
    setBreakpoints(readReplayBreakpoints(replayId));
  }, [replayId]);

  const update = useCallback(
    (updater: (current: ReplayBreakpoint[]) => ReplayBreakpoint[]) => {
      if (!replayId) return;
      setBreakpoints((current) => {
        const next = updater(current);
        writeReplayBreakpoints(replayId, next);
        return next;
      });
    },
    [replayId],
  );

  const addBreakpoint = useCallback(
    (time: number, label = "") => {
      update((current) => {
        const clampedTime = Math.min(Math.max(0, time), Math.max(0, duration));
        const breakpoint = createReplayBreakpoint(
          clampedTime,
          label,
          current.length,
        );
        return [...current, breakpoint].sort((a, b) => a.time - b.time);
      });
    },
    [duration, update],
  );

  const removeBreakpoint = useCallback(
    (id: string) => {
      update((current) => current.filter((item) => item.id !== id));
    },
    [update],
  );

  return {
    breakpoints,
    addBreakpoint,
    removeBreakpoint,
  };
}
