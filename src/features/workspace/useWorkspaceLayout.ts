import { useCallback, useEffect, useRef, useState } from "react";
import type { ReplayLoadStatus } from "../../types";

const RIGHT_PANEL_WIDTH_KEY = "replay-cast-right-panel-width";
const RIGHT_PANEL_MIN_WIDTH = 360;
const RIGHT_PANEL_MAX_WIDTH = 920;

export type InspectorPanel = "closed" | "analysis" | "breakpoints";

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

interface UseWorkspaceLayoutOptions {
  hasSession: boolean;
  loadStatus: ReplayLoadStatus;
  selectedId: string | null;
}

export function useWorkspaceLayout({
  hasSession,
  loadStatus,
  selectedId,
}: UseWorkspaceLayoutOptions) {
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [inspector, setInspector] = useState<InspectorPanel>("closed");
  const [rightPanelWidth, setRightPanelWidth] = useState(initialRightPanelWidth);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const toggleLibrary = useCallback(
    () => setLibraryOpen((current) => !current),
    [],
  );
  const closeInspector = useCallback(() => setInspector("closed"), []);
  const toggleAnalysis = useCallback(
    () =>
      setInspector((current) =>
        current === "analysis" ? "closed" : "analysis",
      ),
    [],
  );
  const toggleBreakpoints = useCallback(
    () =>
      setInspector((current) =>
        current === "breakpoints" ? "closed" : "breakpoints",
      ),
    [],
  );
  const openBreakpoints = useCallback(() => setInspector("breakpoints"), []);

  const stopResize = useCallback(() => {
    resizeRef.current = null;
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
  }, []);

  const handleResizeMove = useCallback((event: PointerEvent) => {
    const drag = resizeRef.current;
    if (!drag) return;
    const next = drag.startWidth + (drag.startX - event.clientX);
    setRightPanelWidth(
      Math.min(RIGHT_PANEL_MAX_WIDTH, Math.max(RIGHT_PANEL_MIN_WIDTH, next)),
    );
  }, []);

  const handleResizeEnd = useCallback(() => {
    stopResize();
    window.removeEventListener("pointermove", handleResizeMove);
    window.removeEventListener("pointerup", handleResizeEnd);
    setRightPanelWidth((current) => {
      try {
        localStorage.setItem(RIGHT_PANEL_WIDTH_KEY, String(current));
      } catch {
        // The in-memory width remains usable in private mode.
      }
      return current;
    });
  }, [handleResizeMove, stopResize]);

  const handleResizeStart = useCallback(
    (event: React.PointerEvent) => {
      event.preventDefault();
      resizeRef.current = {
        startX: event.clientX,
        startWidth: rightPanelWidth,
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", handleResizeMove);
      window.addEventListener("pointerup", handleResizeEnd);
    },
    [handleResizeEnd, handleResizeMove, rightPanelWidth],
  );

  useEffect(
    () => () => {
      window.removeEventListener("pointermove", handleResizeMove);
      window.removeEventListener("pointerup", handleResizeEnd);
      stopResize();
    },
    [handleResizeEnd, handleResizeMove, stopResize],
  );

  useEffect(() => {
    if (loadStatus === "ready" && selectedId) setLibraryOpen(false);
    else if (loadStatus === "idle" && !selectedId) setLibraryOpen(true);
  }, [loadStatus, selectedId]);

  useEffect(() => {
    if (!hasSession) setInspector("closed");
  }, [hasSession]);

  return {
    libraryOpen,
    inspector,
    rightPanelWidth,
    toggleLibrary,
    closeInspector,
    toggleAnalysis,
    toggleBreakpoints,
    openBreakpoints,
    handleResizeStart,
  };
}
