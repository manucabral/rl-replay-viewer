import { memo, useEffect, useMemo, useState } from "react";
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
import {
  analyzeCoaching,
  type CoachingAnalysis as CoachingDataset,
} from "../lib/coachingAnalysis";
import {
  deriveReplayStats,
  type PlayerReplayStats,
} from "../lib/replayStats";
import { eventKindLabel, formatDuration } from "../lib/replays";
import {
  computePlayerInsights,
  resolveBoostEfficiency,
} from "../lib/playerInsights";
import { resolveCarVisual } from "../lib/carVisualFidelity";
import { TacticalMap } from "./TacticalMap";
import { BoostAnalysis } from "./BoostAnalysis";
import { CoachingAnalysis } from "./CoachingAnalysis";
import { GuidedReview, type GuidedReviewRequest } from "./GuidedReview";
import { PostMatchReportPanel } from "./PostMatchReportPanel";
import {
  analyzeCompetitiveReplay,
  type CompetitiveAnalysis,
} from "../lib/competitiveAnalysis";

type AnalysisSection =
  | "overview"
  | "team"
  | "players"
  | "boost"
  | "positioning"
  | "decisions"
  | "review";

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
}

type ReplayWithCoaching = ReplayModel & {
  coachingAnalysis?: CoachingDataset;
  competitiveAnalysis?: CompetitiveAnalysis;
};

const SECTIONS: Array<{
  id: AnalysisSection;
  label: string;
}> = [
  { id: "overview", label: "Overview" },
  { id: "team", label: "Team" },
  { id: "players", label: "Players" },
  { id: "boost", label: "Boost" },
  { id: "positioning", label: "Positioning" },
  { id: "decisions", label: "Decisions" },
  { id: "review", label: "Review" },
];

const DEFAULT_OVERLAY: AnalysisOverlayOptions = {
  ball: true,
  players: true,
  pressure: false,
  shots: true,
  averages: true,
};

const ROLE_LABELS: Record<RotationRole, string> = {
  first: "FIRST MAN",
  second: "SECOND MAN",
  third: "THIRD MAN",
};

function teamName(team: number) {
  return team === 0 ? "BLUE" : "ORANGE";
}

function eventKey(event: ReplayTimelineEvent, index: number) {
  return event.id ?? `${event.kind}-${event.time}-${index}`;
}

function percentage(value: number) {
  return `${Math.round(value)}%`;
}

function calloutLabel(item: { label?: string; title?: string }) {
  return item.label ?? item.title ?? "Review";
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
}: ReplayAnalysisPanelProps) {
  const [section, setSection] = useState<AnalysisSection>("overview");
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [overlayOptions, setOverlayOptions] =
    useState<AnalysisOverlayOptions>(DEFAULT_OVERLAY);
  const stats = useMemo(() => deriveReplayStats(replay), [replay]);
  const coaching = useMemo(
    () => {
      const precomputed = (replay as ReplayWithCoaching).coachingAnalysis;
      return precomputed?.version === 2
        ? precomputed
        : analyzeCoaching(
            analysis,
            tactical,
            rotations,
            replay.timelineEvents,
          );
    },
    [analysis, replay.timelineEvents, rotations, tactical],
  );
  const competitive = useMemo(() => {
    const precomputed = (replay as ReplayWithCoaching).competitiveAnalysis;
    return precomputed?.version === 1
      ? precomputed
      : analyzeCompetitiveReplay(analysis, tactical, replay);
  }, [analysis, replay, tactical]);
  const insights = useMemo(
    () => computePlayerInsights(analysis, tactical),
    [analysis, tactical],
  );
  const boostEfficiency = useMemo(
    () => resolveBoostEfficiency(replay, analysis),
    [analysis, replay],
  );
  const rosterById = useMemo(
    () => new Map(roster.map((player) => [player.id, player])),
    [roster],
  );
  const reviewEvents = useMemo(
    () =>
      replay.timelineEvents.filter((event) =>
        ["goal", "shot", "save", "demo"].includes(event.kind),
      ),
    [replay.timelineEvents],
  );

  useEffect(() => {
    onAnalysisOverlay(overlayVisible, overlayOptions);
    return () => onAnalysisOverlay(false, overlayOptions);
  }, [onAnalysisOverlay, overlayOptions, overlayVisible]);

  const toggleOverlay = (key: keyof AnalysisOverlayOptions) => {
    setOverlayOptions((current) => ({ ...current, [key]: !current[key] }));
  };

  const matchFormat =
    rotations.format === "doubles"
      ? "2v2 DOUBLES"
      : rotations.format === "standard"
        ? "3v3 STANDARD"
        : rotations.teamSize
          ? `${rotations.teamSize}v${rotations.teamSize}`
          : "FORMAT UNKNOWN";
  const liveSeconds = tactical.possession.liveSeconds;
  const score = [0, 1].map((team) =>
    stats
      .filter((player) => (player.isTeamZero ? 0 : 1) === team)
      .reduce((total, player) => total + player.goals, 0),
  );
  const teamStatTotals = ([0, 1] as const).map((team) => {
    const players = stats.filter(
      (player) => (player.isTeamZero ? 0 : 1) === team,
    );
    const sum = (field: keyof PlayerReplayStats) =>
      players.reduce((total, player) => total + (player[field] as number), 0);
    const shots = sum("shots");
    const goals = sum("goals");
    return {
      team,
      goals,
      shots,
      shootingPercent: shots > 0 ? (goals / shots) * 100 : 0,
      saves: sum("saves"),
      assists: sum("assists"),
      demos: sum("demos"),
      boostUsed: sum("boostUsed"),
      boostPickups: sum("boostPickups"),
    };
  });
  interface CompareRow {
    label: string;
    blue: number;
    orange: number;
    format?: (value: number) => string;
  }

  const teamTotalRows: CompareRow[] = [
    { label: "GOALS", blue: teamStatTotals[0].goals, orange: teamStatTotals[1].goals },
    { label: "SHOTS", blue: teamStatTotals[0].shots, orange: teamStatTotals[1].shots },
    {
      label: "SHOOTING %",
      blue: teamStatTotals[0].shootingPercent,
      orange: teamStatTotals[1].shootingPercent,
      format: (value) => `${value.toFixed(0)}%`,
    },
    { label: "SAVES", blue: teamStatTotals[0].saves, orange: teamStatTotals[1].saves },
    { label: "ASSISTS", blue: teamStatTotals[0].assists, orange: teamStatTotals[1].assists },
    { label: "DEMOS", blue: teamStatTotals[0].demos, orange: teamStatTotals[1].demos },
    {
      label: "BOOST USED",
      blue: teamStatTotals[0].boostUsed,
      orange: teamStatTotals[1].boostUsed,
    },
    {
      label: "BOOST PADS",
      blue: teamStatTotals[0].boostPickups,
      orange: teamStatTotals[1].boostPickups,
    },
  ];

  const matchImpactRows: CompareRow[] = (() => {
    const dangerousShots = [0, 1].map(
      (team) =>
        competitive.shotDanger.filter(
          (shot) =>
            shot.team === team &&
            (shot.level === "high" || shot.level === "open-net"),
        ).length,
    );
    const escapes = [0, 1].map(
      (team) =>
        competitive.defensiveSequences.filter(
          (sequence) =>
            sequence.defendingTeam === team && sequence.result === "escaped",
        ).length,
    );
    const fifties = tactical.fiftySummary;
    return [
      {
        label: "HIGH-DANGER SHOTS",
        blue: dangerousShots[0],
        orange: dangerousShots[1],
      },
      {
        label: "FIFTIES WON",
        blue: fifties[0].won,
        orange: fifties[1].won,
      },
      {
        label: "FIFTIES NEUTRAL",
        blue: fifties[0].neutral,
        orange: fifties[1].neutral,
      },
      {
        label: "FIFTIES LOST",
        blue: fifties[0].lost,
        orange: fifties[1].lost,
      },
      {
        label: "DEFENSIVE ESCAPES",
        blue: escapes[0],
        orange: escapes[1],
      },
    ];
  })();

  const teamProductionRows: CompareRow[] = (() => {
    const production = coaching.production;
    const possession = coaching.possession;
    const fifties = tactical.fiftySummary;
    return [
      {
        label: "CONVERSION %",
        blue: production[0].conversionPercent,
        orange: production[1].conversionPercent,
        format: (value: number) => `${value.toFixed(0)}%`,
      },
      { label: "SAVES", blue: production[0].saves, orange: production[1].saves },
      { label: "DEMOS", blue: production[0].demos, orange: production[1].demos },
      { label: "PASSES", blue: production[0].passes, orange: production[1].passes },
      { label: "CENTERS", blue: production[0].centers, orange: production[1].centers },
      {
        label: "POSSESSIONS",
        blue: possession[0].possessions,
        orange: possession[1].possessions,
      },
      {
        label: "AVG CONTROL (S)",
        blue: possession[0].averageSeconds,
        orange: possession[1].averageSeconds,
        format: (value: number) => value.toFixed(1),
      },
      {
        label: "QUICK TURNOVERS",
        blue: possession[0].quickTurnovers,
        orange: possession[1].quickTurnovers,
      },
      { label: "FIFTIES WON", blue: fifties[0].won, orange: fifties[1].won },
      {
        label: "FIFTIES NEUTRAL",
        blue: fifties[0].neutral,
        orange: fifties[1].neutral,
      },
      { label: "FIFTIES LOST", blue: fifties[0].lost, orange: fifties[1].lost },
      {
        label: "FOLLOW-UPS",
        blue: fifties[0].followUps,
        orange: fifties[1].followUps,
      },
    ];
  })();

  const renderCompareRow = (row: CompareRow) => {
    const total = Math.max(1, row.blue + row.orange);
    const format = row.format ?? ((value: number) => `${value}`);
    return (
      <article key={row.label}>
        <strong>{format(row.blue)}</strong>
        <i>
          <b style={{ width: `${(row.blue / total) * 100}%` }} />
          <em style={{ width: `${(row.orange / total) * 100}%` }} />
        </i>
        <strong>{format(row.orange)}</strong>
        <span>{row.label}</span>
      </article>
    );
  };

  return (
    <aside className="analysis-workspace" aria-label="Replay analysis">
      <nav className="analysis-workspace__nav" aria-label="Analysis sections">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={section === item.id ? "is-active" : ""}
            onClick={() => setSection(item.id)}
            aria-current={section === item.id ? "page" : undefined}
          >
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <main className="analysis-workspace__content">
        {section === "overview" ? (
          <div className="analysis-overview">
            <section className="analysis-scoreboard">
              <article className="is-blue">
                <span>BLUE</span>
                <strong>{score[0]}</strong>
                <small>{percentage(tactical.possession.bluePercent)} CONTROL</small>
              </article>
              <div>
                <span>FINAL</span>
                <strong>VS</strong>
                <small>{matchFormat}</small>
              </div>
              <article className="is-orange">
                <span>ORANGE</span>
                <strong>{score[1]}</strong>
                <small>{percentage(tactical.possession.orangePercent)} CONTROL</small>
              </article>
            </section>

            <section
              className="analysis-team-totals"
              aria-label="Team comparison"
            >
              <header className="analysis-team-totals__verdict">
                <span>{report.teamComparison.verdict}</span>
                <small>
                  {report.teamComparison.blueScore.toFixed(1)} BLUE ·{" "}
                  {report.teamComparison.orangeScore.toFixed(1)} ORANGE
                </small>
              </header>
              {report.teamComparison.categories.map((category) => (
                <article
                  key={category.id}
                  title={`${category.explanation} (${category.weight}% of the verdict score)`}
                >
                  <strong>{category.blue.toFixed(0)}</strong>
                  <i>
                    <b style={{ width: `${category.blue}%` }} />
                    <em style={{ width: `${category.orange}%` }} />
                  </i>
                  <strong>{category.orange.toFixed(0)}</strong>
                  <span>{category.label}</span>
                </article>
              ))}
              <span className="analysis-team-totals__divider">
                MATCH IMPACT
              </span>
              {matchImpactRows.map(renderCompareRow)}
              <span className="analysis-team-totals__divider">
                TEAM TOTALS
              </span>
              {teamTotalRows.map(renderCompareRow)}
            </section>

            <section className="analysis-briefing">
              <div className="analysis-briefing__lead">
                <h2>{report.headline}</h2>
                <p>{report.summary}</p>
              </div>
              <div className="analysis-callouts">
                <article>
                  <span>WHAT WORKED</span>
                  {(report.strengths.length
                    ? report.strengths
                    : coaching.strengths
                  )
                    .slice(0, 3)
                    .map((item) => (
                      <div key={`${calloutLabel(item)}-${item.detail}`}>
                        <strong>{calloutLabel(item)}</strong>
                        <small>{item.detail}</small>
                      </div>
                    ))}
                </article>
                <article className="is-review">
                  <span>NEXT REVIEW</span>
                  {(report.errors.length ? report.errors : coaching.priorities)
                    .slice(0, 3)
                    .map((item) => (
                      <div key={`${calloutLabel(item)}-${item.detail}`}>
                        <strong>{calloutLabel(item)}</strong>
                        <small>{item.detail}</small>
                      </div>
                    ))}
                </article>
              </div>
            </section>

            <section className="analysis-key-moments">
              <span>KEY MOMENTS</span>
              {report.moments.slice(0, 3).map((moment) => (
                <button
                  key={moment.id}
                  type="button"
                  onClick={() => onSeek(Math.max(0, moment.time - 1.5))}
                >
                  <time>{formatDuration(moment.time)}</time>
                  <strong>{moment.label}</strong>
                  <small>{moment.detail}</small>
                </button>
              ))}
            </section>
          </div>
        ) : null}

        {section === "team" ? (
          <div className="analysis-team">
            <header className="analysis-section-title">
              <h2>Team</h2>
            </header>
            <section
              className="analysis-team-totals"
              aria-label="Team production comparison"
            >
              <header className="analysis-team-totals__verdict">
                <span>BLUE {coaching.production[0].goals} GOALS ·{" "}
                  {coaching.production[0].shots} SHOTS</span>
                <small>
                  {coaching.production[1].goals} GOALS ·{" "}
                  {coaching.production[1].shots} SHOTS ORANGE
                </small>
              </header>
              {teamProductionRows.map(renderCompareRow)}
            </section>
            <section className="analysis-rotation-board">
              <header>
                <span>ROTATION LOAD</span>
                <strong>{matchFormat}</strong>
              </header>
              <div>
                {rotations.players.map((player) => {
                  const total = Math.max(
                    0.1,
                    player.firstSeconds +
                      player.secondSeconds +
                      player.thirdSeconds,
                  );
                  const roles: Array<[RotationRole, number]> = [
                    ["first", player.firstSeconds],
                    ["second", player.secondSeconds],
                    ["third", player.thirdSeconds],
                  ];
                  return (
                    <article
                      key={player.playerId}
                      className={player.team === 0 ? "is-blue" : "is-orange"}
                    >
                      <header>
                        <strong>{player.playerName}</strong>
                        <small>{player.transitions} ROLE CHANGES</small>
                      </header>
                      {roles
                        .filter(([role]) =>
                          rotations.format === "doubles" ? role !== "third" : true,
                        )
                        .map(([role, seconds]) => (
                          <div key={role}>
                            <span>
                              {role === "second" && rotations.format === "doubles"
                                ? "LAST MAN"
                                : ROLE_LABELS[role]}
                            </span>
                            <i><b style={{ width: `${(seconds / total) * 100}%` }} /></i>
                            <strong>{percentage((seconds / total) * 100)}</strong>
                          </div>
                        ))}
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}

        {section === "players" ? (
          <div className="analysis-players">
            <header className="analysis-section-title">
              <h2>Players</h2>
            </header>
            <div className="analysis-player-grid">
              {stats.map((player) => {
                const insight = insights[player.id];
                const efficiency = boostEfficiency[player.id];
                const car = rosterById.get(player.id);
                const visual = resolveCarVisual(car?.carName, car?.hitboxType);
                const coachingPlayer = coaching.players.find(
                  (item) => item.playerId === player.id,
                );
                const reportPlayer = report.players.find(
                  (item) => item.playerId === player.id,
                );
                return (
                  <article
                    key={player.id}
                    className={player.isTeamZero ? "is-blue" : "is-orange"}
                  >
                    <header>
                      <div>
                        <span>{player.isTeamZero ? "BLUE" : "ORANGE"}</span>
                        <h3>{player.name}</h3>
                        <small>{car?.carName ?? "UNKNOWN CAR"} · {visual.label}</small>
                      </div>
                      <strong>{player.score}<small>SCORE</small></strong>
                    </header>
                    <div className="analysis-player-production">
                      <span><b>{player.goals}</b>GOALS</span>
                      <span><b>{player.assists}</b>ASSISTS</span>
                      <span><b>{player.shots}</b>SHOTS</span>
                      <span><b>{player.saves}</b>SAVES</span>
                      <span><b>{player.demos}</b>DEMOS</span>
                    </div>
                    <div className="analysis-player-meters">
                      {(
                        [
                          ["SHOOTING", player.shootingPercent],
                          ["SUPERSONIC", insight?.supersonicPercent ?? 0],
                          ["BEHIND BALL", coachingPlayer?.behindBallPercent ?? 0],
                          ["PAD EFFICIENCY", efficiency?.efficiencyPercent ?? 100],
                        ] as Array<[string, number]>
                      ).map(([label, value]) => (
                        <div key={label}>
                          <span>{label}</span>
                          <i><b style={{ width: `${value}%` }} /></i>
                          <strong>{percentage(value)}</strong>
                        </div>
                      ))}
                    </div>
                    <dl>
                      <div><dt>Contacts / dodge</dt><dd>{reportPlayer?.metrics.contacts ?? 0} / {reportPlayer?.metrics.dodgeContacts ?? 0}</dd></div>
                      <div><dt>Control</dt><dd>{(reportPlayer?.metrics.controlledSeconds ?? 0).toFixed(1)}s</dd></div>
                      <div>
                        <dt>Fifties W-N-L</dt>
                        <dd>
                          {reportPlayer?.metrics.fiftiesWon ?? 0}-
                          {reportPlayer?.metrics.fiftiesNeutral ?? 0}-
                          {reportPlayer?.metrics.fiftiesLost ?? 0}
                        </dd>
                      </div>
                      <div><dt>Passes / centers</dt><dd>{reportPlayer?.metrics.passes ?? 0} / {reportPlayer?.metrics.centers ?? 0}</dd></div>
                      <div><dt>Avg / max speed</dt><dd>{(reportPlayer?.metrics.averageSpeedKph ?? 0).toFixed(0)} / {player.maxSpeedKph} km/h</dd></div>
                      <div><dt>Shot avg / max</dt><dd>{player.averageShotSpeedKph.toFixed(0)} / {player.maxShotSpeedKph.toFixed(0)} km/h</dd></div>
                      <div><dt>Air / ground</dt><dd>{(reportPlayer?.metrics.aerialSeconds ?? 0).toFixed(0)} / {(reportPlayer?.metrics.groundSeconds ?? 0).toFixed(0)}s</dd></div>
                      <div><dt>Recovery quick / slow</dt><dd>{reportPlayer?.metrics.quickRecoveries ?? 0} / {reportPlayer?.metrics.slowRecoveries ?? 0}</dd></div>
                      <div><dt>Ball / teammate</dt><dd>{(reportPlayer?.metrics.averageBallDistanceMeters ?? 0).toFixed(1)} / {(reportPlayer?.metrics.averageTeammateDistanceMeters ?? 0).toFixed(1)} m</dd></div>
                      <div><dt>Max speed</dt><dd>{player.maxSpeedKph} km/h</dd></div>
                      <div><dt>Distance</dt><dd>{insight?.distanceMeters.toFixed(0) ?? "—"} m</dd></div>
                      <div><dt>Big / small pads</dt><dd>{efficiency?.bigPadPickups ?? player.bigBoostPickups} / {efficiency?.smallPadPickups ?? Math.max(0, player.boostPickups - player.bigBoostPickups)}</dd></div>
                      <div><dt>Wasted / avg boost</dt><dd>{(efficiency?.wastedUnits ?? 0).toFixed(0)} / {(reportPlayer?.metrics.averageBoost ?? 0).toFixed(0)}</dd></div>
                    </dl>
                    <footer>
                      <span>FIELD OCCUPANCY</span>
                      <div>
                        <i className="is-def" style={{ width: `${insight?.defensiveThirdPercent ?? 0}%` }} />
                        <i className="is-mid" style={{ width: `${insight?.neutralThirdPercent ?? 0}%` }} />
                        <i className="is-off" style={{ width: `${insight?.offensiveThirdPercent ?? 0}%` }} />
                      </div>
                      <small>DEF / MID / OFF</small>
                    </footer>
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}

        {section === "boost" ? (
          <BoostAnalysis replay={replay} analysis={analysis} />
        ) : null}

        {section === "positioning" ? (
          <div className="analysis-positioning">
            <header className="analysis-section-title">
              <h2>Positioning</h2>
            </header>
            <div className="analysis-positioning__layout">
              <TacticalMap
                dataset={analysis}
                tactical={tactical}
                currentTime={currentTime}
                onSeek={onSeek}
              />
              <aside className="analysis-overlay-control">
                <header>
                  <span>STADIUM LAYER</span>
                  <strong>3D PATHING</strong>
                </header>
                <button
                  type="button"
                  className={overlayVisible ? "is-active" : ""}
                  onClick={() => setOverlayVisible((visible) => !visible)}
                >
                  <i /> {overlayVisible ? "VISIBLE IN REPLAY" : "SHOW IN REPLAY"}
                </button>
                {(
                  [
                    ["ball", "Ball trail", "Possession route"],
                    ["players", "Player trails", "Movement routes"],
                    ["pressure", "Pressure", "Near-ball clusters"],
                    ["shots", "Shots", "Shot origin"],
                    ["averages", "Average position", "Team shape"],
                  ] as Array<[keyof AnalysisOverlayOptions, string, string]>
                ).map(([key, label, detail]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={overlayOptions[key]}
                      onChange={() => toggleOverlay(key)}
                    />
                    <span><strong>{label}</strong><small>{detail}</small></span>
                  </label>
                ))}
              </aside>
            </div>
          </div>
        ) : null}

        {section === "decisions" ? (
          <CoachingAnalysis
            analysis={coaching}
            onSeek={onSeek}
          />
        ) : null}

        {section === "review" ? (
          <div className="analysis-review">
            <header className="analysis-section-title">
              <h2>Review</h2>
            </header>
            <div className="analysis-review__grid">
              <GuidedReview
                tactical={tactical}
                rotations={rotations}
                duration={analysis.duration}
                activeReviewId={activeReviewId}
                onReview={onGuidedReview}
              />
              <section className="analysis-event-ledger">
                <header>
                  <span>MATCH LEDGER</span>
                  <strong>{reviewEvents.length} NATIVE EVENTS</strong>
                </header>
                <div>
                  {reviewEvents.map((event, index) => (
                    <button
                      key={eventKey(event, index)}
                      type="button"
                      className={event.isTeamZero === false ? "is-orange" : "is-blue"}
                      onClick={() => onSeek(event.seekTime ?? event.time)}
                    >
                      <time>{formatDuration(event.time)}</time>
                      <span>
                        <strong>{eventKindLabel(event.kind)}</strong>
                        <small>{event.playerName ?? event.secondaryPlayerName ?? "Match event"}</small>
                      </span>
                      <i>↗</i>
                    </button>
                  ))}
                </div>
              </section>
            </div>
            <PostMatchReportPanel report={report} tactical={tactical} onSeek={onSeek} />
          </div>
        ) : null}
      </main>
    </aside>
  );
});
