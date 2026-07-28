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
import { analyzeCoaching } from "../lib/coachingAnalysis";
import { deriveReplayStats } from "../lib/replayStats";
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

function teamCategoryRead(report: PostMatchReport, team: 0 | 1) {
  const ranked = report.teamComparison.categories
    .map((category) => ({
      ...category,
      margin:
        team === 0
          ? category.blue - category.orange
          : category.orange - category.blue,
    }))
    .sort((left, right) => right.margin - left.margin);
  return {
    strength: ranked[0] ?? null,
    problem: ranked[ranked.length - 1] ?? null,
  };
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
    () =>
      analyzeCoaching(
        analysis,
        tactical,
        rotations,
        replay.timelineEvents,
      ),
    [analysis, replay.timelineEvents, rotations, tactical],
  );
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

            <section className={`analysis-verdict is-${report.teamComparison.verdict.toLowerCase().replaceAll(" ", "-")}`}>
              <div>
                <span>PERFORMANCE VERDICT</span>
                <strong>{report.teamComparison.verdict}</strong>
                <small>
                  {report.teamComparison.blueScore.toFixed(1)} BLUE ·{" "}
                  {report.teamComparison.orangeScore.toFixed(1)} ORANGE
                </small>
              </div>
              <div className="analysis-verdict__categories">
                {report.teamComparison.categories.map((category) => (
                  <article key={category.id} title={category.explanation}>
                    <span>{category.label}</span>
                    <i>
                      <b style={{ width: `${category.blue}%` }} />
                      <em style={{ width: `${category.orange}%` }} />
                    </i>
                    <small>{category.weight}%</small>
                  </article>
                ))}
              </div>
            </section>

            <section className="analysis-briefing">
              <div className="analysis-briefing__lead">
                <span>MATCH READ</span>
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

            <section className="analysis-team-reads">
              {([0, 1] as const).map((team) => {
                const read = teamCategoryRead(report, team);
                return (
                  <article key={team} className={team === 0 ? "is-blue" : "is-orange"}>
                    <header>{teamName(team)}</header>
                    <div>
                      <span>MAIN STRENGTH</span>
                      <strong>{read.strength?.label ?? "Even profile"}</strong>
                      <small>{read.strength?.explanation}</small>
                    </div>
                    <div>
                      <span>MAIN PROBLEM</span>
                      <strong>{read.problem?.label ?? "No clear weakness"}</strong>
                      <small>{read.problem?.explanation}</small>
                    </div>
                  </article>
                );
              })}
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
              <span>TEAM STRUCTURE / {matchFormat}</span>
              <h2>Production, control & rotation</h2>
            </header>
            <div className="analysis-team-grid">
              {coaching.production.map((production, team) => {
                const possession = coaching.possession[team];
                return (
                  <article
                    key={production.team}
                    className={team === 0 ? "is-blue" : "is-orange"}
                  >
                    <header>
                      <span>{teamName(team)} TEAM</span>
                      <strong>{production.goals}</strong>
                      <small>GOALS / {production.shots} SHOTS</small>
                    </header>
                    <dl>
                      <div><dt>Conversion</dt><dd>{percentage(production.conversionPercent)}</dd></div>
                      <div><dt>Saves</dt><dd>{production.saves}</dd></div>
                      <div><dt>Demos</dt><dd>{production.demos}</dd></div>
                      <div><dt>Passes</dt><dd>{production.passes}</dd></div>
                      <div><dt>Centers</dt><dd>{production.centers}</dd></div>
                      <div><dt>Possessions</dt><dd>{possession.possessions}</dd></div>
                      <div><dt>Avg. control</dt><dd>{possession.averageSeconds.toFixed(1)}s</dd></div>
                      <div><dt>Quick turnovers</dt><dd>{possession.quickTurnovers}</dd></div>
                    </dl>
                  </article>
                );
              })}
            </div>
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
              <span>PLAYER REPORTS</span>
              <h2>Output, movement & support</h2>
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
                    <dl>
                      <div><dt>Contacts / dodge</dt><dd>{reportPlayer?.metrics.contacts ?? 0} / {reportPlayer?.metrics.dodgeContacts ?? 0}</dd></div>
                      <div><dt>Control</dt><dd>{(reportPlayer?.metrics.controlledSeconds ?? 0).toFixed(1)}s</dd></div>
                      <div><dt>Challenges won</dt><dd>{reportPlayer?.metrics.challengesWon ?? 0}</dd></div>
                      <div><dt>Passes / centers</dt><dd>{reportPlayer?.metrics.passes ?? 0} / {reportPlayer?.metrics.centers ?? 0}</dd></div>
                      <div><dt>Avg / max speed</dt><dd>{(reportPlayer?.metrics.averageSpeedKph ?? 0).toFixed(0)} / {player.maxSpeedKph} km/h</dd></div>
                      <div><dt>Shot avg / max</dt><dd>{player.averageShotSpeedKph.toFixed(0)} / {player.maxShotSpeedKph.toFixed(0)} km/h</dd></div>
                      <div><dt>Air / ground</dt><dd>{(reportPlayer?.metrics.aerialSeconds ?? 0).toFixed(0)} / {(reportPlayer?.metrics.groundSeconds ?? 0).toFixed(0)}s</dd></div>
                      <div><dt>Recovery quick / slow</dt><dd>{reportPlayer?.metrics.quickRecoveries ?? 0} / {reportPlayer?.metrics.slowRecoveries ?? 0}</dd></div>
                      <div><dt>Ball / teammate</dt><dd>{(reportPlayer?.metrics.averageBallDistanceMeters ?? 0).toFixed(1)} / {(reportPlayer?.metrics.averageTeammateDistanceMeters ?? 0).toFixed(1)} m</dd></div>
                      <div><dt>Shooting</dt><dd>{percentage(player.shootingPercent)}</dd></div>
                      <div><dt>Max speed</dt><dd>{player.maxSpeedKph} km/h</dd></div>
                      <div><dt>Distance</dt><dd>{insight?.distanceMeters.toFixed(0) ?? "—"} m</dd></div>
                      <div><dt>Supersonic</dt><dd>{percentage(insight?.supersonicPercent ?? 0)}</dd></div>
                      <div><dt>Behind ball</dt><dd>{percentage(coachingPlayer?.behindBallPercent ?? 0)}</dd></div>
                      <div><dt>Pad efficiency</dt><dd>{percentage(efficiency?.efficiencyPercent ?? 100)}</dd></div>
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
              <span>SPATIAL REVIEW</span>
              <h2>Heatmaps, movement & spacing</h2>
              <p>Time-weighted field occupation with live locations and the full 34-pad Soccar layout.</p>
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
            dataset={analysis}
            tactical={tactical}
            rotations={rotations}
            timeline={replay.timelineEvents}
            onSeek={onSeek}
          />
        ) : null}

        {section === "review" ? (
          <div className="analysis-review">
            <header className="analysis-section-title">
              <span>VOD REVIEW</span>
              <h2>Evidence before conclusions</h2>
              <p>Open the play three seconds early, verify the read, then turn it into one actionable adjustment.</p>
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
