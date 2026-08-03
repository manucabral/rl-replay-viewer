import { memo, useEffect, useMemo, useRef, useState } from "react";
import "./replay-analysis.css";
import type {
  ReplayModel,
  ReplayPlayerInfo,
  ReplayTimelineEvent,
} from "@rlrml/player";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import type { AnalysisOverlayOptions } from "../lib/analysisOverlay";
import type { TacticalAnalysis } from "../lib/tacticalAnalysis";
import type { PostMatchReport } from "../lib/postMatchReport";
import type { RotationAnalysis, RotationRole } from "../lib/rotationAnalysis";
import { eventKindLabel, formatDuration } from "../lib/replays";
import { resolveCarVisual } from "../lib/carVisualFidelity";
import { getXgModelInfo } from "../lib/expectedGoals";
import { groupReviewSignals } from "../lib/reviewSignals";
import {
  nextGoalProbabilityAt,
  type NextGoalProbability,
} from "../lib/stateValue";
import { TacticalMap } from "./TacticalMap";
import { BoostAnalysis } from "./BoostAnalysis";
import { GuidedReview, type GuidedReviewRequest } from "./GuidedReview";
import { PostMatchReportPanel } from "./PostMatchReportPanel";
import {
  useReplayAnalysisViewModel,
  type TeamCompareRow,
} from "../features/analysis/useReplayAnalysisViewModel";

type AnalysisSection = "overview" | "team" | "players" | "tactical" | "review";
type TeamLens = "attack" | "defense" | "rotation" | "boost";
type ReviewFilter = "all" | "pending" | "reviewed" | "saved";
type OverlayToggleKey = "ball" | "players" | "pressure" | "shots" | "averages";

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
  onAnalysisOverlay: (visible: boolean, options: AnalysisOverlayOptions) => void;
  onSeek: (time: number) => void;
}

const SECTIONS: Array<{ id: AnalysisSection; label: string; short: string }> = [
  { id: "overview", label: "Overview", short: "01" },
  { id: "team", label: "Team", short: "02" },
  { id: "players", label: "Players", short: "03" },
  { id: "tactical", label: "Tactical", short: "04" },
  { id: "review", label: "Review", short: "05" },
];

const TEAM_LENSES: Array<{ id: TeamLens; label: string }> = [
  { id: "attack", label: "Attack" },
  { id: "defense", label: "Defense" },
  { id: "rotation", label: "Rotation" },
  { id: "boost", label: "Boost" },
];

const DEFAULT_OVERLAY: AnalysisOverlayOptions = {
  ball: true,
  players: true,
  pressure: false,
  shots: true,
  averages: true,
  trailMode: "recent",
  currentTime: 0,
  trailWindowSeconds: 8,
  focusPlayerId: null,
};

const ROLE_LABELS: Record<RotationRole, string> = {
  first: "FIRST MAN",
  second: "SECOND MAN",
  third: "THIRD MAN",
};

function percentage(value: number) {
  return `${Math.round(value)}%`;
}

function eventKey(event: ReplayTimelineEvent, index: number) {
  return event.id ?? `${event.kind}-${event.time}-${index}`;
}

function calloutLabel(item: { label?: string; title?: string }) {
  return item.label ?? item.title ?? "Review";
}

function initialSection(): AnalysisSection {
  if (typeof window === "undefined") return "overview";
  const candidate = new URLSearchParams(window.location.search).get("analysis");
  return SECTIONS.some((item) => item.id === candidate)
    ? (candidate as AnalysisSection)
    : "overview";
}

function initialQueryValue(name: string): string | null {
  return typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search).get(name);
}

function loadReviewState(key: string): Record<string, "reviewed" | "saved"> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "{}") as Record<string, "reviewed" | "saved">;
  } catch {
    return {};
  }
}

function tabArrowNavigation<T extends string>(
  event: React.KeyboardEvent<HTMLButtonElement>,
  items: Array<{ id: T }>,
  current: T,
  select: (value: T) => void,
) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const currentIndex = items.findIndex((item) => item.id === current);
  const delta = event.key === "ArrowRight" ? 1 : -1;
  const next = items[(currentIndex + delta + items.length) % items.length];
  select(next.id);
  document.getElementById(`${event.currentTarget.id.split("-").slice(0, -1).join("-")}-${next.id}`)?.focus();
}

const TeamComparison = memo(function TeamComparison({
  rows,
}: {
  rows: TeamCompareRow[];
}) {
  return (
    <div className="analysis-comparison-list">
      {rows.map((row) => {
        const total = Math.max(1, Math.abs(row.blue) + Math.abs(row.orange));
        const format = row.format ?? ((value: number) => `${value}`);
        return (
          <article key={row.label}>
            <strong className="is-blue">{format(row.blue)}</strong>
            <div aria-hidden="true">
              <i style={{ width: `${(Math.abs(row.blue) / total) * 100}%` }} />
              <b style={{ width: `${(Math.abs(row.orange) / total) * 100}%` }} />
            </div>
            <strong className="is-orange">{format(row.orange)}</strong>
            <span>{row.label}</span>
          </article>
        );
      })}
    </div>
  );
});

const MomentumChart = memo(function MomentumChart({
  samples,
  currentTime,
  duration,
  markers,
  onSeek,
}: {
  samples: NextGoalProbability[];
  currentTime: number;
  duration: number;
  markers: Array<{ id: string; time: number; label: string; team: 0 | 1 | null }>;
  onSeek: (time: number) => void;
}) {
  const paths = useMemo(() => {
    if (!samples.length) return { blue: "", orange: "", neutral: "" };
    const step = Math.max(1, Math.ceil(samples.length / 240));
    let blue = samples[0]?.blueGoal ?? 0;
    let orange = samples[0]?.orangeGoal ?? 0;
    let neutral = samples[0]?.neutral ?? 1;
    const smoothed = samples.map((sample) => {
      blue = blue * .65 + sample.blueGoal * .35;
      orange = orange * .65 + sample.orangeGoal * .35;
      neutral = neutral * .65 + sample.neutral * .35;
      return { ...sample, blueGoal: blue, orangeGoal: orange, neutral };
    });
    const picked = smoothed.filter((_, index) => index % step === 0);
    const points = (key: "blueGoal" | "orangeGoal") =>
      picked
        .map((sample) => {
          const x = (sample.time / Math.max(1, duration)) * 100;
          const y = 100 - sample[key] * 100;
          return `${x.toFixed(2)},${y.toFixed(2)}`;
        })
        .join(" ");
    const neutralPoints = picked.map((sample) => `${((sample.time / Math.max(1, duration)) * 100).toFixed(2)},${(100 - sample.neutral * 100).toFixed(2)}`).join(" ");
    return { blue: points("blueGoal"), orange: points("orangeGoal"), neutral: neutralPoints };
  }, [duration, samples]);

  const marker = Math.min(100, Math.max(0, (currentTime / Math.max(1, duration)) * 100));
  return (
    <section className="analysis-momentum" aria-labelledby="momentum-title">
      <header>
        <div>
          <span>MATCH FLOW</span>
          <h3 id="momentum-title">Next-goal pressure</h3>
        </div>
        <small><i className="is-blue" /> BLUE <i className="is-orange" /> ORANGE · 10S WINDOW</small>
      </header>
      <div className="analysis-momentum__plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Estimated next-goal probability throughout the replay">
          <line x1="0" y1="50" x2="100" y2="50" />
          <polyline className="is-blue" points={paths.blue} />
          <polyline className="is-orange" points={paths.orange} />
          <polyline className="is-neutral" points={paths.neutral} />
        </svg>
        <input type="range" min={0} max={Math.max(1, duration)} step={.1} value={Math.min(currentTime, duration)} onChange={(event) => onSeek(Number(event.currentTarget.value))} aria-label="Seek replay from next-goal pressure timeline" />
        <div className="analysis-momentum__events">{markers.map((event) => <button key={event.id} type="button" className={event.team === null ? "is-neutral" : event.team === 0 ? "is-blue" : "is-orange"} style={{ insetInlineStart: `${(event.time / Math.max(1, duration)) * 100}%` }} onClick={() => onSeek(Math.max(0, event.time - 1.5))} aria-label={`${event.label} at ${formatDuration(event.time)}`} title={`${event.label} · ${formatDuration(event.time)}`} />)}</div>
        <i className="analysis-momentum__cursor" style={{ insetInlineStart: `${marker}%` }} />
      </div>
      <footer><span>0:00</span><span>HEURISTIC ESTIMATE · BLUE / ORANGE / NEUTRAL</span><span>{formatDuration(duration)}</span></footer>
    </section>
  );
});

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
}: ReplayAnalysisPanelProps) {
  const reviewStorageKey = `rl-review-v1:${analysis.duration.toFixed(1)}:${analysis.players.map((player) => player.id).join("|")}`;
  const [section, setSection] = useState<AnalysisSection>(initialSection);
  const [teamLens, setTeamLens] = useState<TeamLens>(() => {
    const value = initialQueryValue("lens");
    return TEAM_LENSES.some((lens) => lens.id === value) ? value as TeamLens : "attack";
  });
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(() => initialQueryValue("player"));
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>(() => {
    const value = initialQueryValue("review");
    return value === "pending" || value === "reviewed" || value === "saved" ? value : "all";
  });
  const [reviewState, setReviewState] = useState<Record<string, "reviewed" | "saved">>(() => loadReviewState(reviewStorageKey));
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [overlayOptions, setOverlayOptions] = useState<AnalysisOverlayOptions>(DEFAULT_OVERLAY);
  const contentRef = useRef<HTMLElement>(null);
  const reviewStorageKeyRef = useRef(reviewStorageKey);
  const skipReviewSaveRef = useRef(false);
  const {
    stats,
    coaching,
    competitive,
    insights,
    boostEfficiency,
    rosterById,
    reviewEvents,
    matchFormat,
    score,
    teamTotalRows,
    matchImpactRows,
    teamProductionRows,
  } = useReplayAnalysisViewModel({ replay, roster, analysis, tactical, rotations });

  const overlaySecond = Math.floor(currentTime);
  const overlayTime = overlayVisible ? overlaySecond : 0;
  useEffect(() => {
    onAnalysisOverlay(overlayVisible, {
      ...overlayOptions,
      currentTime: overlayTime,
      focusPlayerId: selectedPlayerId,
    });
    return () => onAnalysisOverlay(false, overlayOptions);
  }, [onAnalysisOverlay, overlayOptions, overlayTime, overlayVisible, selectedPlayerId]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("analysis", section);
    url.searchParams.set("lens", teamLens);
    if (selectedPlayerId) url.searchParams.set("player", selectedPlayerId);
    else url.searchParams.delete("player");
    url.searchParams.set("review", reviewFilter);
    window.history.replaceState(window.history.state, "", url);
    contentRef.current?.scrollTo({ top: 0 });
  }, [reviewFilter, section, selectedPlayerId, teamLens]);

  useEffect(() => {
    reviewStorageKeyRef.current = reviewStorageKey;
    skipReviewSaveRef.current = true;
    setReviewState(loadReviewState(reviewStorageKey));
  }, [reviewStorageKey]);

  useEffect(() => {
    if (reviewStorageKeyRef.current !== reviewStorageKey) return;
    if (skipReviewSaveRef.current) {
      skipReviewSaveRef.current = false;
      return;
    }
    window.localStorage.setItem(reviewStorageKey, JSON.stringify(reviewState));
  }, [reviewState, reviewStorageKey]);

  const toggleOverlay = (key: OverlayToggleKey) => {
    setOverlayOptions((current) => ({ ...current, [key]: !current[key] }));
  };
  const liveState = nextGoalProbabilityAt(competitive.nextGoalProbabilities, currentTime);
  const selectedStat = stats.find((player) => player.id === selectedPlayerId) ?? stats[0];
  const selectedReport = report.players.find((player) => player.playerId === selectedStat?.id);
  const selectedCoaching = coaching.players.find((player) => player.playerId === selectedStat?.id);
  const selectedInsight = selectedStat ? insights[selectedStat.id] : undefined;
  const selectedBoost = selectedStat ? boostEfficiency[selectedStat.id] : undefined;
  const selectedXg = competitive.shotDanger
    .filter((shot) => shot.playerId === selectedStat?.id)
    .reduce((sum, shot) => sum + shot.xg, 0);
  const selectedTurnovers = competitive.costlyTurnovers.filter(
    (turnover) => turnover.playerId === selectedStat?.id,
  );
  const selectedRotationFindings = rotations.findings.filter((finding) =>
    selectedStat ? finding.playerIds.includes(selectedStat.id) : false,
  );

  const reviewQueue = useMemo(
    () => groupReviewSignals(competitive.costlyTurnovers, rotations.findings),
    [competitive.costlyTurnovers, rotations.findings],
  );
  const filteredReviewQueue = useMemo(() => {
    if (reviewFilter === "all") return reviewQueue;
    if (reviewFilter === "saved") {
      return reviewQueue.filter((group) => reviewState[group.id] === "saved");
    }
    if (reviewFilter === "reviewed") {
      return reviewQueue.filter((group) => reviewState[group.id] === "reviewed");
    }
    return reviewQueue.filter((group) => !reviewState[group.id]);
  }, [reviewFilter, reviewQueue, reviewState]);

  const timelineMarkers = useMemo(() => [
    ...replay.timelineEvents.filter((event) => event.kind === "goal" || event.kind === "shot" || event.kind === "save").map((event, index) => ({ id: eventKey(event, index), time: event.time, label: eventKindLabel(event.kind), team: event.isTeamZero === undefined ? null : event.isTeamZero ? 0 as const : 1 as const })),
    ...competitive.costlyTurnovers.map((turnover) => ({ id: turnover.id, time: turnover.time, label: "Costly turnover", team: turnover.team })),
  ], [competitive.costlyTurnovers, replay.timelineEvents]);
  const playerTouchValues = useMemo(() => {
    const values = new Map<string, { added: number; lost: number; net: number; touches: number }>();
    for (const touch of competitive.touchOutcomes) {
      const current = values.get(touch.playerId) ?? { added: 0, lost: 0, net: 0, touches: 0 };
      current.net += touch.valueAdded;
      current.touches += 1;
      if (touch.valueAdded > 0) current.added += touch.valueAdded;
      else current.lost += Math.abs(touch.valueAdded);
      values.set(touch.playerId, current);
    }
    return values;
  }, [competitive.touchOutcomes]);
  const selectedTouchValue = selectedStat ? playerTouchValues.get(selectedStat.id) : undefined;
  const selectedTeamValues = selectedStat
    ? stats.filter((player) => player.isTeamZero === selectedStat.isTeamZero).map((player) => playerTouchValues.get(player.id)?.net ?? 0)
    : [];
  const teamAverageTouchValue = selectedTeamValues.reduce((sum, value) => sum + value, 0) / Math.max(1, selectedTeamValues.length);
  const selectedTouches = useMemo(
    () => [...competitive.touchOutcomes
      .filter((touch) => touch.playerId === selectedStat?.id && Math.abs(touch.valueAdded) >= .025)]
      .sort((left, right) => Math.abs(right.valueAdded) - Math.abs(left.valueAdded))
      .slice(0, 5),
    [competitive.touchOutcomes, selectedStat?.id],
  );
  const modelInfo = getXgModelInfo();
  const modelDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(modelInfo.trainedAt));
  const dataConfidence = (
    report.dataQuality.nativePercent +
    report.dataQuality.contactResolutionPercent +
    report.dataQuality.highConfidenceContactPercent
  ) / 3;

  const attackRows = teamProductionRows.filter((row) =>
    ["CONVERSION %", "PASSES", "CENTERS", "POSSESSIONS", "AVG CONTROL (S)"].includes(row.label),
  );
  const defenseRows = matchImpactRows
    .filter((row) => ["HIGH-DANGER SHOTS", "FIFTIES WON", "DEFENSIVE ESCAPES", "COSTLY TURNOVERS"].includes(row.label))
    .map((row) => row.label === "HIGH-DANGER SHOTS"
      ? { ...row, label: "HIGH-DANGER CONCEDED", blue: row.orange, orange: row.blue }
      : row);

  return (
    <aside className="analysis-workspace" aria-label="Replay analysis">
      <nav className="analysis-workspace__nav" aria-label="Analysis sections" role="tablist">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            id={`analysis-tab-${item.id}`}
            type="button"
            role="tab"
            aria-label={item.label}
            aria-selected={section === item.id}
            aria-controls={`analysis-panel-${item.id}`}
            className={section === item.id ? "is-active" : ""}
            onClick={() => setSection(item.id)}
            onKeyDown={(event) => tabArrowNavigation(event, SECTIONS, section, setSection)}
          >
            <small>{item.short}</small><span>{item.label}</span>
          </button>
        ))}
      </nav>

      <section ref={contentRef} className="analysis-workspace__content">
        {section === "overview" ? (
          <div id="analysis-panel-overview" role="tabpanel" aria-labelledby="analysis-tab-overview" className="analysis-overview">
            <header className="analysis-command">
              <div><span>MATCH VERDICT</span><h2>{report.headline}</h2><p>{report.summary}</p></div>
              <div className="analysis-confidence-chip"><span>DATA CONFIDENCE</span><strong>{dataConfidence.toFixed(0)}%</strong><small>NATIVE · RESOLVED · HIGH CONFIDENCE</small></div>
            </header>

            <section className="analysis-scoreboard" aria-label="Final score and current next-goal probability">
              <article className="is-blue"><span>BLUE</span><strong>{score[0]}</strong><small>{percentage(tactical.possession.bluePercent)} CONTROL · {percentage((liveState?.blueGoal ?? 0) * 100)} NEXT 10S</small></article>
              <div><span>FINAL</span><strong>VS</strong><small>{matchFormat}</small></div>
              <article className="is-orange"><span>ORANGE</span><strong>{score[1]}</strong><small>{percentage(tactical.possession.orangePercent)} CONTROL · {percentage((liveState?.orangeGoal ?? 0) * 100)} NEXT 10S</small></article>
            </section>

            <MomentumChart samples={competitive.nextGoalProbabilities} currentTime={currentTime} duration={analysis.duration} markers={timelineMarkers} onSeek={onSeek} />

            <section className="analysis-impact-strip" aria-label="Match impact summary">
              {matchImpactRows.filter((row) => ["EXPECTED GOALS (xG)", "HIGH-DANGER SHOTS", "COSTLY TURNOVERS", "PEAK NEXT-GOAL (10S)"].includes(row.label)).map((row) => (
                <article key={row.label}><span>{row.label}</span><strong><b>{row.format ? row.format(row.blue) : row.blue}</b><i>/</i><em>{row.format ? row.format(row.orange) : row.orange}</em></strong><small>BLUE / ORANGE</small></article>
              ))}
            </section>

            <details className="analysis-methodology">
              <summary>How these estimates were produced</summary>
              <div>
                <article><span>EXPECTED GOALS</span><strong>TRAINED · MODEL V{modelInfo.version}</strong><p>{modelInfo.sampleCount} training shots · {modelInfo.validation?.samples ?? 0} validation shots · trained {modelDate}</p><small>Brier {modelInfo.validation?.brier.toFixed(3) ?? "—"} · small local sample</small></article>
                <article><span>NEXT-GOAL VALUE</span><strong>HEURISTIC · 10S WINDOW</strong><p>Ball progress, velocity, possession, boost and defensive coverage.</p><small>Useful for relative swings; not a calibrated scoring probability yet.</small></article>
              </div>
            </details>

            <section className="analysis-story-grid">
              <article className="analysis-story is-positive"><header><span>WHAT WORKED</span><small>SUPPORTED SIGNALS</small></header>{(report.strengths.length ? report.strengths : coaching.strengths).slice(0, 2).map((item) => <div key={`${calloutLabel(item)}-${item.detail}`}><strong>{calloutLabel(item)}</strong><p>{item.detail}</p></div>)}</article>
              <article className="analysis-story is-review"><header><span>NEXT REVIEW</span><small>PRIORITY ORDER</small></header>{(report.errors.length ? report.errors : coaching.priorities).slice(0, 3).map((item) => <button type="button" key={`${calloutLabel(item)}-${item.detail}`} onClick={() => item.time === undefined ? setSection("review") : onSeek(Math.max(0, item.time - 2))}><strong>{calloutLabel(item)}</strong><small>{item.detail}</small><i>{item.time === undefined ? "OPEN REVIEW" : formatDuration(item.time)}</i></button>)}</article>
            </section>
          </div>
        ) : null}

        {section === "team" ? (
          <div id="analysis-panel-team" role="tabpanel" aria-labelledby="analysis-tab-team" className="analysis-team">
            <header className="analysis-section-title"><span>COLLECTIVE SHAPE</span><h2>Team systems</h2><p>Read the diagnosis first, then inspect the evidence by phase.</p></header>
            <div className="analysis-lens-tabs" role="tablist" aria-label="Team analysis lens">{TEAM_LENSES.map((lens) => <button key={lens.id} id={`team-lens-${lens.id}`} type="button" role="tab" aria-selected={teamLens === lens.id} aria-controls={`team-panel-${lens.id}`} className={teamLens === lens.id ? "is-active" : ""} onClick={() => setTeamLens(lens.id)} onKeyDown={(event) => tabArrowNavigation(event, TEAM_LENSES, teamLens, setTeamLens)}>{lens.label}</button>)}</div>
            {teamLens === "attack" ? <section id="team-panel-attack" role="tabpanel" aria-labelledby="team-lens-attack" className="analysis-lens-panel"><header><span>ATTACK READ</span><strong>{coaching.production[0].shots + coaching.production[1].shots} TOTAL SHOTS</strong></header><TeamComparison rows={attackRows} /></section> : null}
            {teamLens === "defense" ? <section id="team-panel-defense" role="tabpanel" aria-labelledby="team-lens-defense" className="analysis-lens-panel"><header><span>DEFENSIVE READ</span><strong>{competitive.defensiveSequences.length} PRESSURE SEQUENCES</strong></header><TeamComparison rows={defenseRows} /></section> : null}
            {teamLens === "rotation" ? (
              <section id="team-panel-rotation" role="tabpanel" aria-labelledby="team-lens-rotation" className="analysis-rotation-board"><header><span>ROTATION LOAD</span><strong>{reviewQueue.filter((group) => group.representative.source === "rotation").length} PATTERNS · {rotations.findings.length} OCCURRENCES</strong></header><div>{rotations.players.map((player) => { const total = Math.max(.1, player.firstSeconds + player.secondSeconds + player.thirdSeconds); const roles: Array<[RotationRole, number]> = [["first", player.firstSeconds], ["second", player.secondSeconds], ["third", player.thirdSeconds]]; return <article key={player.playerId} className={player.team === 0 ? "is-blue" : "is-orange"}><header><strong>{player.playerName}</strong><small>{player.transitions} ROLE CHANGES</small></header>{roles.filter(([role]) => rotations.format !== "doubles" || role !== "third").map(([role, seconds]) => <div key={role}><span>{role === "second" && rotations.format === "doubles" ? "LAST MAN" : ROLE_LABELS[role]}</span><i><b style={{ width: `${(seconds / total) * 100}%` }} /></i><strong>{percentage((seconds / total) * 100)}</strong></div>)}</article>; })}</div></section>
            ) : null}
            {teamLens === "boost" ? <section id="team-panel-boost" role="tabpanel" aria-labelledby="team-lens-boost"><BoostAnalysis replay={replay} analysis={analysis} tactical={tactical} /></section> : null}
            {teamLens !== "boost" ? <details className="analysis-advanced"><summary>Show advanced team metrics</summary><TeamComparison rows={teamTotalRows} /></details> : null}
          </div>
        ) : null}

        {section === "players" ? (
          <div id="analysis-panel-players" role="tabpanel" aria-labelledby="analysis-tab-players" className="analysis-players">
            <header className="analysis-section-title"><span>INDIVIDUAL FILM ROOM</span><h2>Player profile</h2><p>Impact, decisions, positioning and boost in one focused view.</p></header>
            <div className="analysis-player-tabs" role="tablist" aria-label="Select player">{stats.map((player) => <button key={player.id} id={`player-tab-${player.id}`} type="button" role="tab" aria-selected={player.id === selectedStat?.id} aria-controls="selected-player-profile" className={`${player.isTeamZero ? "is-blue" : "is-orange"}${player.id === selectedStat?.id ? " is-active" : ""}`} onClick={() => setSelectedPlayerId(player.id)} onKeyDown={(event) => selectedStat ? tabArrowNavigation(event, stats, selectedStat.id, setSelectedPlayerId) : undefined}><span>{player.isTeamZero ? "BLUE" : "ORANGE"}</span><strong>{player.name}</strong></button>)}</div>
            {selectedStat ? (
              <article id="selected-player-profile" role="tabpanel" aria-labelledby={`player-tab-${selectedStat.id}`} className={`analysis-player-profile ${selectedStat.isTeamZero ? "is-blue" : "is-orange"}`}>
                <header><div><span>{selectedStat.isTeamZero ? "BLUE PLAYER" : "ORANGE PLAYER"}</span><h3>{selectedStat.name}</h3><small>{rosterById.get(selectedStat.id)?.carName ?? "UNKNOWN CAR"} · {resolveCarVisual(rosterById.get(selectedStat.id)?.carName, rosterById.get(selectedStat.id)?.hitboxType).label}</small></div><strong>{selectedStat.score}<small>SCORE</small></strong></header>
                <div className="analysis-player-kpis"><div><span>PRODUCTION</span><strong>{selectedStat.goals}<small>G</small> {selectedStat.assists}<small>A</small> {selectedStat.saves}<small>S</small></strong></div><div><span>EXPECTED GOALS</span><strong>{selectedXg.toFixed(2)}</strong></div><div><span>TOUCH VALUE</span><strong className={(selectedTouchValue?.net ?? 0) >= 0 ? "is-positive" : "is-negative"}>{(selectedTouchValue?.net ?? 0) >= 0 ? "+" : ""}{((selectedTouchValue?.net ?? 0) * 100).toFixed(1)}<small> PT</small></strong><small>{((selectedTouchValue?.net ?? 0) - teamAverageTouchValue) >= 0 ? "+" : ""}{(((selectedTouchValue?.net ?? 0) - teamAverageTouchValue) * 100).toFixed(1)} vs team avg</small></div><div><span>REVIEW FLAGS</span><strong>{selectedTurnovers.length + selectedRotationFindings.length}</strong></div></div>
                <div className="analysis-player-domains">
                  <section><header><span>DECISIONS</span></header><dl><div><dt>Control</dt><dd>{selectedReport?.metrics.controlledSeconds.toFixed(1) ?? "0.0"}s</dd></div><div><dt>Fifties W-N-L</dt><dd>{selectedReport?.metrics.fiftiesWon ?? 0}-{selectedReport?.metrics.fiftiesNeutral ?? 0}-{selectedReport?.metrics.fiftiesLost ?? 0}</dd></div><div><dt>Passes / centers</dt><dd>{selectedReport?.metrics.passes ?? 0} / {selectedReport?.metrics.centers ?? 0}</dd></div><div><dt>Slow recoveries</dt><dd>{selectedReport?.metrics.slowRecoveries ?? 0}</dd></div></dl></section>
                  <section><header><span>POSITIONING</span></header><dl><div><dt>Behind ball</dt><dd>{percentage(selectedCoaching?.behindBallPercent ?? 0)}</dd></div><div><dt>Ball distance</dt><dd>{selectedCoaching?.averageBallDistanceMeters.toFixed(1) ?? "—"}m</dd></div><div><dt>Team spacing</dt><dd>{selectedCoaching?.averageTeammateDistanceMeters.toFixed(1) ?? "—"}m</dd></div><div><dt>DEF / MID / OFF</dt><dd>{percentage(selectedInsight?.defensiveThirdPercent ?? 0)} / {percentage(selectedInsight?.neutralThirdPercent ?? 0)} / {percentage(selectedInsight?.offensiveThirdPercent ?? 0)}</dd></div></dl></section>
                  <section><header><span>BOOST</span></header><dl><div><dt>Average</dt><dd>{selectedReport?.metrics.averageBoost.toFixed(0) ?? 0}</dd></div><div><dt>Value kept</dt><dd>{percentage(selectedBoost?.efficiencyPercent ?? 100)}</dd></div><div><dt>Small / big</dt><dd>{selectedBoost?.smallPadPickups ?? 0} / {selectedBoost?.bigPadPickups ?? 0}</dd></div><div><dt>Missed / detours</dt><dd>{selectedBoost?.ignoredSmallPads ?? 0} / {selectedBoost?.bigBoostDetours ?? 0}</dd></div></dl></section>
                </div>
                <section className="analysis-touch-ledger"><header><span>HIGHEST-IMPACT TOUCHES</span><small>NEXT-GOAL VALUE CHANGE</small></header>{selectedTouches.length ? selectedTouches.map((touch) => <button key={touch.id} type="button" className={touch.valueAdded >= 0 ? "is-positive" : "is-negative"} onClick={() => onGuidedReview({ id: touch.id, label: `${touch.playerName}: ${touch.kind}`, start: Math.max(0, touch.time - 2.5), end: Math.min(analysis.duration, touch.time + 3.5), playerId: touch.playerId, speed: .5, loop: false })}><time>{formatDuration(touch.time)}</time><strong>{touch.kind}</strong><span>{touch.valueAdded >= 0 ? "+" : ""}{(touch.valueAdded * 100).toFixed(1)} PT</span></button>) : <p>No touches cleared the meaningful-impact threshold.</p>}</section>
                <section className="analysis-player-read"><header><span>COACH READ</span><small>ESTIMATED + HEURISTIC</small></header>{[...(selectedReport?.strengths ?? []).slice(0, 1), ...(selectedReport?.errors ?? []).slice(0, 2)].map((signal) => <article key={`${signal.label}-${signal.detail}`} className={`is-${signal.tone}`}><strong>{signal.label}</strong><p>{signal.detail}</p>{signal.time !== undefined ? <button type="button" onClick={() => onSeek(Math.max(0, signal.time! - 2))}>WATCH {formatDuration(signal.time)}</button> : null}</article>)}</section>
              </article>
            ) : <p className="analysis-empty">No player data available.</p>}
          </div>
        ) : null}

        {section === "tactical" ? (
          <div id="analysis-panel-tactical" role="tabpanel" aria-labelledby="analysis-tab-tactical" className="analysis-positioning analysis-tactical">
            <header className="analysis-section-title"><span>SPATIAL WORKBENCH</span><h2>Tactical map</h2><p>Synchronize shape, pressure and routes with the replay.</p></header>
            <div className="analysis-positioning__layout"><TacticalMap dataset={analysis} tactical={tactical} currentTime={currentTime} onSeek={onSeek} /><aside className="analysis-overlay-control" aria-label="Replay overlay layers"><header><span>STADIUM LAYER</span><strong>3D PATHING</strong></header><button type="button" className={overlayVisible ? "is-active" : ""} onClick={() => setOverlayVisible((visible) => !visible)} aria-pressed={overlayVisible}><i aria-hidden="true" /> {overlayVisible ? "VISIBLE IN REPLAY" : "SHOW IN REPLAY"}</button><div className="analysis-trail-mode" role="group" aria-label="Trail time range">{([ ["recent", "RECENT 8S"], ["focused", "FOCUS"], ["full", "FULL"] ] as const).map(([mode, label]) => <button key={mode} type="button" className={overlayOptions.trailMode === mode ? "is-active" : ""} aria-pressed={overlayOptions.trailMode === mode} onClick={() => setOverlayOptions((current) => ({ ...current, trailMode: mode }))}>{label}</button>)}</div>{overlayOptions.trailMode === "focused" ? <label className="analysis-overlay-focus"><span><strong>Focus player</strong><small>Only this route remains visible</small></span><select value={selectedPlayerId ?? ""} onChange={(event) => setSelectedPlayerId(event.currentTarget.value || null)} aria-label="3D trail focus player"><option value="">All players</option>{stats.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label> : null}{([ ["ball", "Ball trail", "Possession route"], ["players", "Player trails", "Movement routes"], ["pressure", "Pressure", "Near-ball clusters"], ["shots", "Shots", "Shot origin"], ["averages", "Average position", "Team shape"] ] as Array<[OverlayToggleKey, string, string]>).map(([key, label, detail]) => <label key={key}><input type="checkbox" checked={overlayOptions[key]} onChange={() => toggleOverlay(key)} /><span><strong>{label}</strong><small>{detail}</small></span></label>)}</aside></div>
          </div>
        ) : null}

        {section === "review" ? (
          <div id="analysis-panel-review" role="tabpanel" aria-labelledby="analysis-tab-review" className="analysis-review">
            <header className="analysis-section-title"><span>VERDICT → EVIDENCE → REPLAY</span><h2>Review queue</h2><p>Highest-impact estimated and heuristic moments first.</p></header>
            <div className="analysis-review-filters" role="group" aria-label="Review status filter">{([ ["all", "ALL"], ["pending", "PENDING"], ["reviewed", "REVIEWED"], ["saved", "SAVED"] ] as const).map(([value, label]) => <button key={value} type="button" className={reviewFilter === value ? "is-active" : ""} aria-pressed={reviewFilter === value} onClick={() => setReviewFilter(value)}>{label}<small>{value === "all" ? reviewQueue.length : value === "pending" ? reviewQueue.filter((group) => !reviewState[group.id]).length : reviewQueue.filter((group) => reviewState[group.id] === value).length}</small></button>)}</div>
            <section className="analysis-priority-queue"><header><span>PRIORITY PATTERNS</span><strong>{filteredReviewQueue.length} GROUPS · {filteredReviewQueue.reduce((sum, group) => sum + group.occurrences.length, 0)} OCCURRENCES</strong></header><div>{filteredReviewQueue.length ? filteredReviewQueue.map((group) => { const item = group.representative; const status = reviewState[group.id]; return <article key={group.id} className={`${group.team === 0 ? "is-blue" : "is-orange"}${status ? ` is-${status}` : ""}`}><button type="button" className="analysis-priority-queue__watch" onClick={() => { setReviewState((current) => current[group.id] === "saved" ? current : { ...current, [group.id]: "reviewed" }); onGuidedReview({ id: item.id, label: group.title, start: Math.max(0, item.time - 4), end: Math.min(analysis.duration, item.time + 4), playerId: item.playerId, speed: .5, loop: false }); }}><time>{formatDuration(item.time)}</time><span><small>{group.kind} · {group.confidence.toUpperCase()} · {group.occurrences.length}×</small><strong>{group.title}</strong><p>{group.detail}</p></span><i>{group.impact.toFixed(0)} IMPACT</i></button><footer><button type="button" aria-pressed={status === "reviewed"} onClick={() => setReviewState((current) => { const next = { ...current }; if (next[group.id] === "reviewed") delete next[group.id]; else next[group.id] = "reviewed"; return next; })}>✓ REVIEWED</button><button type="button" aria-pressed={status === "saved"} onClick={() => setReviewState((current) => { const next = { ...current }; if (next[group.id] === "saved") delete next[group.id]; else next[group.id] = "saved"; return next; })}>◆ SAVE</button></footer>{group.occurrences.length > 1 ? <details><summary>{group.occurrences.length} occurrences</summary>{group.occurrences.map((occurrence) => <button key={occurrence.id} type="button" onClick={() => onGuidedReview({ id: occurrence.id, label: occurrence.title, start: Math.max(0, occurrence.time - 4), end: Math.min(analysis.duration, occurrence.time + 4), playerId: occurrence.playerId, speed: .5, loop: false })}><time>{formatDuration(occurrence.time)}</time><span>{occurrence.detail}</span><b>{occurrence.impact.toFixed(0)}</b></button>)}</details> : null}</article>; }) : <p>No review patterns match this filter.</p>}</div></section>
            <details className="analysis-advanced-review"><summary>Open all detected sequences ({rotations.findings.length + tactical.plays.length})</summary><GuidedReview tactical={tactical} rotations={rotations} duration={analysis.duration} activeReviewId={activeReviewId} onReview={onGuidedReview} /></details>
            <section className="analysis-event-ledger"><header><span>MATCH LEDGER</span><strong>{reviewEvents.length} NATIVE EVENTS</strong></header><div>{reviewEvents.map((event, index) => <button key={eventKey(event, index)} type="button" className={event.isTeamZero === false ? "is-orange" : "is-blue"} onClick={() => onSeek(event.seekTime ?? event.time)}><time>{formatDuration(event.time)}</time><span><strong>{eventKindLabel(event.kind)}</strong><small>{event.playerName ?? event.secondaryPlayerName ?? "Match event"}</small></span><i aria-hidden="true">↗</i></button>)}</div></section>
            <PostMatchReportPanel report={report} tactical={tactical} onSeek={onSeek} />
          </div>
        ) : null}
      </section>
    </aside>
  );
});
