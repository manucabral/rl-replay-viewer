import { memo, useEffect, useMemo, useState } from "react";
import type {
  ReplayModel,
  ReplayPlayerInfo,
  ReplayTimelineEvent,
} from "@rlrml/player";
import { deriveReplayStats } from "../lib/replayStats";
import { eventKindLabel, formatDuration } from "../lib/replays";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import {
  analysisTrack,
  intervalMetrics,
  type PlayInterval,
} from "../lib/analysisMetrics";
import type { AnalysisOverlayOptions } from "../lib/analysisOverlay";
import type { TacticalAnalysis } from "../lib/tacticalAnalysis";
import type { PostMatchReport } from "../lib/postMatchReport";
import { TacticalMap } from "./TacticalMap";
import { TacticalTimeline } from "./TacticalTimeline";
import { PostMatchReportPanel } from "./PostMatchReportPanel";
import {
  GuidedReview,
  type GuidedReviewRequest,
} from "./GuidedReview";
import type { RotationAnalysis } from "../lib/rotationAnalysis";
import { resolveCarVisual } from "../lib/carVisualFidelity";

type AnalysisTab =
  | "stats"
  | "events"
  | "tactical"
  | "timeline"
  | "review"
  | "report"
  | "paths"
  | "compare";
type EventFilter = "all" | "goal" | "shot" | "save" | "demo";

interface ReplayAnalysisPanelProps {
  replay: ReplayModel;
  roster: ReplayPlayerInfo[];
  currentTime: number;
  analysis: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  report: PostMatchReport;
  rotations: RotationAnalysis;
  activeReviewId: string | null;
  onGuidedReview: (request: GuidedReviewRequest) => void;
  onAnalysisOverlay: (
    visible: boolean,
    options: AnalysisOverlayOptions,
  ) => void;
  onSeek: (time: number) => void;
  onClose: () => void;
}

const EVENT_FILTERS: Array<{ value: EventFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "goal", label: "Goals" },
  { value: "shot", label: "Shots" },
  { value: "save", label: "Saves" },
  { value: "demo", label: "Demos" },
];

function eventKey(event: ReplayTimelineEvent, index: number) {
  return event.id ?? `${event.kind}-${event.time}-${index}`;
}

export const ReplayAnalysisPanel = memo(function ReplayAnalysisPanel({
  replay,
  roster,
  currentTime,
  analysis,
  tactical,
  report,
  rotations,
  activeReviewId,
  onGuidedReview,
  onAnalysisOverlay,
  onSeek,
  onClose,
}: ReplayAnalysisPanelProps) {
  const [tab, setTab] = useState<AnalysisTab>("stats");
  const [filter, setFilter] = useState<EventFilter>("all");
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [overlayOptions, setOverlayOptions] = useState<AnalysisOverlayOptions>({
    ball: true,
    players: true,
    pressure: false,
    shots: true,
    averages: true,
  });
  const [comparePlayer, setComparePlayer] = useState(
    () => analysis.players[0]?.id ?? "",
  );
  const [intervalA, setIntervalA] = useState<PlayInterval>(() => ({
    start: Math.max(0, currentTime - 10),
    end: Math.max(5, currentTime - 5),
  }));
  const [intervalB, setIntervalB] = useState<PlayInterval>(() => ({
    start: Math.max(0, currentTime - 5),
    end: Math.max(5, currentTime),
  }));
  const stats = useMemo(() => deriveReplayStats(replay), [replay]);
  const rosterById = useMemo(
    () => new Map(roster.map((player) => [player.id, player])),
    [roster],
  );
  const events = useMemo(
    () =>
      replay.timelineEvents.filter(
        (event) =>
          ["goal", "assist", "shot", "save", "demo", "bookmark"].includes(
            event.kind,
          ) &&
          (filter === "all" || event.kind === filter),
      ),
    [filter, replay.timelineEvents],
  );
  const selectedTrack = useMemo(
    () => analysisTrack(analysis, comparePlayer),
    [analysis, comparePlayer],
  );
  const comparison = useMemo(
    () =>
      selectedTrack
        ? {
            a: intervalMetrics(selectedTrack, intervalA),
            b: intervalMetrics(selectedTrack, intervalB),
          }
        : null,
    [intervalA, intervalB, selectedTrack],
  );

  useEffect(() => {
    onAnalysisOverlay(overlayVisible, overlayOptions);
    return () => onAnalysisOverlay(false, overlayOptions);
  }, [onAnalysisOverlay, overlayOptions, overlayVisible]);

  const updateOverlayOption = (key: keyof AnalysisOverlayOptions) => {
    setOverlayOptions((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <aside className="analysis-panel" aria-label="Replay analysis">
      <header className="analysis-panel__head">
        <div>
          <span>MATCH INTELLIGENCE</span>
          <strong>ANALYSIS</strong>
        </div>
        <nav aria-label="Analysis view">
          <button
            className={tab === "stats" ? "is-active" : ""}
            onClick={() => setTab("stats")}
          >
            Stats
          </button>
          <button
            className={tab === "events" ? "is-active" : ""}
            onClick={() => setTab("events")}
          >
            Events
          </button>
          <button
            className={tab === "tactical" ? "is-active" : ""}
            onClick={() => setTab("tactical")}
          >
            Map
          </button>
          <button
            className={tab === "timeline" ? "is-active" : ""}
            onClick={() => setTab("timeline")}
          >
            Timeline
          </button>
          <button
            className={tab === "report" ? "is-active" : ""}
            onClick={() => setTab("report")}
          >
            Report
          </button>
          <button
            className={tab === "review" ? "is-active" : ""}
            onClick={() => setTab("review")}
          >
            Review
          </button>
          <button
            className={tab === "paths" ? "is-active" : ""}
            onClick={() => setTab("paths")}
          >
            Traces
          </button>
          <button
            className={tab === "compare" ? "is-active" : ""}
            onClick={() => setTab("compare")}
          >
            A/B
          </button>
          <button
            className="analysis-panel__close"
            aria-label="Close analysis panel"
            title="Close"
            onClick={onClose}
          >
            ×
          </button>
        </nav>
      </header>

      {tab === "stats" ? (
        <div className="stats-table">
          <div className="stats-table__header">
            <span>PLAYER</span>
            <span>G</span>
            <span>A</span>
            <span>S</span>
            <span>SV</span>
            <span>D</span>
          </div>
          {stats.map((player) => {
            const car = rosterById.get(player.id);
            const visual = resolveCarVisual(car?.carName, car?.hitboxType);
            return (
                <div
                  className={`stats-player ${
                    player.isTeamZero ? "is-blue" : "is-orange"
                  }`}
                  key={player.id}
                >
                  <div>
                    <strong>{player.name}</strong>
                    <small>
                      {car?.carName ?? "UNKNOWN CAR"} ·{" "}
                      {visual.label} ·{" "}
                      {player.maxSpeedKph} KM/H · {player.boostUsed} BOOST ·{" "}
                      {player.boostPickups} PADS
                    </small>
                  </div>
                  <span>{player.goals}</span>
                  <span>{player.assists}</span>
                  <span>{player.shots}</span>
                  <span>{player.saves}</span>
                  <span title={`Demolished ${player.deaths} times`}>
                    {player.demos}
                  </span>
                </div>
            );
          })}
          <footer className="stats-legend">
            G GOAL · A ASSIST · S SHOT · SV SAVE · D DEMO
          </footer>
        </div>
      ) : tab === "events" ? (
        <div className="event-browser">
          <div className="event-filters" aria-label="Filter events">
            {EVENT_FILTERS.map((item) => (
              <button
                key={item.value}
                className={filter === item.value ? "is-active" : ""}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="event-feed">
            {events.length ? (
              events.map((event, index) => {
                const isPast = event.time <= currentTime;
                return (
                  <button
                    key={eventKey(event, index)}
                    className={`event-feed__item event-feed__item--${event.kind}${
                      event.isTeamZero === false ? " is-orange" : ""
                    }${isPast ? " is-past" : ""}`}
                    onClick={() => onSeek(event.seekTime ?? event.time)}
                  >
                    <i>{event.shortLabel ?? event.kind.slice(0, 2)}</i>
                    <span>
                      <strong>{eventKindLabel(event.kind)}</strong>
                      <small>
                        {event.playerName ??
                          event.secondaryPlayerName ??
                          "Match event"}
                      </small>
                    </span>
                    <time>{formatDuration(event.time)}</time>
                  </button>
                );
              })
            ) : (
              <p className="event-feed__empty">No events of this type.</p>
            )}
          </div>
        </div>
      ) : tab === "tactical" ? (
        <TacticalMap
          dataset={analysis}
          tactical={tactical}
          currentTime={currentTime}
          onSeek={onSeek}
        />
      ) : tab === "timeline" ? (
        <TacticalTimeline
          dataset={analysis}
          tactical={tactical}
          currentTime={currentTime}
          onSeek={onSeek}
        />
      ) : tab === "report" ? (
        <PostMatchReportPanel
          report={report}
          tactical={tactical}
          onSeek={onSeek}
        />
      ) : tab === "review" ? (
        <GuidedReview
          tactical={tactical}
          rotations={rotations}
          duration={analysis.duration}
          activeReviewId={activeReviewId}
          onReview={onGuidedReview}
        />
      ) : tab === "paths" ? (
        <div className="analysis-tools">
          <div className="analysis-tools__intro">
            <span>3D LAYER</span>
            <strong>TRAILS AND PRESSURE</strong>
            <p>
              Optimized static geometry: does not recompute during playback.
            </p>
          </div>
          <button
            className={`analysis-master-toggle${
              overlayVisible ? " is-active" : ""
            }`}
            onClick={() => setOverlayVisible((current) => !current)}
          >
            <span>{overlayVisible ? "●" : "○"}</span>
            {overlayVisible ? "LAYER VISIBLE" : "SHOW IN STADIUM"}
          </button>
          <div className="analysis-option-grid">
            {(
              [
                ["ball", "Ball", "White"],
                ["players", "Players", "Blue / orange"],
                ["pressure", "Pressure", "Red zones"],
                ["shots", "Shots", "Yellow dots"],
                ["averages", "Average position", "Green dots"],
              ] as Array<[keyof AnalysisOverlayOptions, string, string]>
            ).map(([key, label, detail]) => (
              <button
                key={key}
                className={overlayOptions[key] ? "is-active" : ""}
                onClick={() => updateOverlayOption(key)}
              >
                <span>{label}</span>
                <small>{detail}</small>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="play-comparator">
          <label>
            PLAYER
            <select
              value={comparePlayer}
              onChange={(event) => setComparePlayer(event.target.value)}
            >
              {analysis.players.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.name}
                </option>
              ))}
            </select>
          </label>
          <div className="compare-intervals">
            {[
              ["A", intervalA, setIntervalA],
              ["B", intervalB, setIntervalB],
            ].map(([label, interval, setter]) => {
              const value = interval as PlayInterval;
              const update = setter as React.Dispatch<
                React.SetStateAction<PlayInterval>
              >;
              return (
                <fieldset key={label as string}>
                  <legend>PLAY {label as string}</legend>
                  <label>
                    FROM
                    <input
                      type="number"
                      min="0"
                      max={analysis.duration}
                      step="0.1"
                      value={value.start.toFixed(1)}
                      onChange={(event) =>
                        update((current) => ({
                          ...current,
                          start: Number(event.target.value),
                        }))
                      }
                    />
                  </label>
                  <label>
                    TO
                    <input
                      type="number"
                      min="0"
                      max={analysis.duration}
                      step="0.1"
                      value={value.end.toFixed(1)}
                      onChange={(event) =>
                        update((current) => ({
                          ...current,
                          end: Number(event.target.value),
                        }))
                      }
                    />
                  </label>
                  <button
                    onClick={() =>
                      update({
                        start: Math.max(0, currentTime - 5),
                        end: currentTime,
                      })
                    }
                  >
                    USE LAST 5 S
                  </button>
                </fieldset>
              );
            })}
          </div>
          {comparison ? (
            <div className="compare-results">
              {[
                ["Speed", comparison.a.averageSpeedKph, comparison.b.averageSpeedKph, "km/h"],
                ["Boost used", comparison.a.boostUsed, comparison.b.boostUsed, ""],
                ["Distance", comparison.a.distanceMeters, comparison.b.distanceMeters, "m"],
                ["X position", comparison.a.averagePosition.x, comparison.b.averagePosition.x, "m"],
                ["Y position", comparison.a.averagePosition.y, comparison.b.averagePosition.y, "m"],
              ].map(([label, a, b, unit]) => (
                <div key={label as string}>
                  <span>{label as string}</span>
                  <strong>{(a as number).toFixed(1)} {unit as string}</strong>
                  <i>
                    {((b as number) - (a as number)) >= 0 ? "+" : ""}
                    {((b as number) - (a as number)).toFixed(1)}
                  </i>
                  <strong>{(b as number).toFixed(1)} {unit as string}</strong>
                </div>
              ))}
              <footer><b>A</b> BASE · <i>Δ</i> DIFFERENCE · <b>B</b> COMPARED</footer>
            </div>
          ) : null}
        </div>
      )}
    </aside>
  );
});
