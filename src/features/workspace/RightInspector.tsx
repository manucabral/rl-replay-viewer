import { lazy, Suspense } from "react";
import { BreakpointsPanel } from "../../components/BreakpointsPanel";
import type { GuidedReviewRequest } from "../../components/GuidedReview";
import type { AnalysisOverlayOptions } from "../../lib/analysisOverlay";
import type { ReplayBreakpoint } from "../../lib/replayBreakpoints";
import type { ReplaySession } from "../../types";
import type { InspectorPanel } from "./useWorkspaceLayout";

const ReplayAnalysisPanel = lazy(() =>
  import("../../components/ReplayAnalysisPanel").then((module) => ({
    default: module.ReplayAnalysisPanel,
  })),
);

interface RightInspectorProps {
  panel: InspectorPanel;
  session: ReplaySession;
  breakpoints: ReplayBreakpoint[];
  activeReviewId: string | null;
  onResizeStart: (event: React.PointerEvent) => void;
  onToggleAnalysis: () => void;
  onToggleBreakpoints: () => void;
  onClose: () => void;
  onAddBreakpoint: (label?: string) => void;
  onRemoveBreakpoint: (id: string) => void;
  onSeek: (time: number) => void;
  onGuidedReview: (request: GuidedReviewRequest) => void;
  onAnalysisOverlay: (
    visible: boolean,
    options: AnalysisOverlayOptions,
  ) => void;
}

export function RightInspector({
  panel,
  session,
  breakpoints,
  activeReviewId,
  onResizeStart,
  onToggleAnalysis,
  onToggleBreakpoints,
  onClose,
  onAddBreakpoint,
  onRemoveBreakpoint,
  onSeek,
  onGuidedReview,
  onAnalysisOverlay,
}: RightInspectorProps) {
  const open = panel !== "closed";
  return (
    <aside
      className={`right-panel${open ? "" : " is-collapsed"}`}
      aria-label="Analysis and breakpoints sidebar"
    >
      {open ? (
        <div
          className="right-panel__resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          onPointerDown={onResizeStart}
        />
      ) : null}
      <nav className="right-panel__tabs">
        <button
          type="button"
          className={panel === "analysis" ? "is-active" : ""}
          aria-pressed={panel === "analysis"}
          onClick={onToggleAnalysis}
        >
          ANALYSIS
        </button>
        <button
          type="button"
          className={panel === "breakpoints" ? "is-active" : ""}
          aria-pressed={panel === "breakpoints"}
          onClick={onToggleBreakpoints}
        >
          BREAKPOINTS
        </button>
        {open ? (
          <button
            type="button"
            className="right-panel__close"
            aria-label="Close sidebar"
            onClick={onClose}
          >
            ×
          </button>
        ) : null}
      </nav>
      <div className="right-panel__body">
        {panel === "breakpoints" ? (
          <BreakpointsPanel
            breakpoints={breakpoints}
            currentTime={session.snapshot.currentTime}
            duration={session.snapshot.duration}
            onAdd={onAddBreakpoint}
            onSeek={onSeek}
            onRemove={onRemoveBreakpoint}
          />
        ) : null}
        {panel === "analysis" ? (
          <Suspense fallback={null}>
            <ReplayAnalysisPanel
              replay={session.replay}
              roster={session.player.adapter.playerList}
              currentTime={session.snapshot.currentTime}
              analysis={session.analysis}
              tactical={session.tactical}
              report={session.report}
              rotations={session.rotations}
              activeReviewId={activeReviewId}
              onGuidedReview={onGuidedReview}
              onAnalysisOverlay={onAnalysisOverlay}
              onSeek={onSeek}
            />
          </Suspense>
        ) : null}
      </div>
    </aside>
  );
}
