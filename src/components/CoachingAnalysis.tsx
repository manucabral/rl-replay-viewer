import { memo, useMemo, useState } from "react";
import type { ReplayTimelineEvent } from "@rlrml/player";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import {
  analyzeCoaching,
  type CoachingAnalysis as CoachingDataset,
} from "../lib/coachingAnalysis";
import { formatDuration } from "../lib/replays";
import type { RotationAnalysis } from "../lib/rotationAnalysis";
import type { TacticalAnalysis } from "../lib/tacticalAnalysis";

type CoachingView =
  | "overview"
  | "challenges"
  | "recoveries"
  | "kickoffs"
  | "teamplay"
  | "goals";

interface CoachingAnalysisProps {
  dataset: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  rotations: RotationAnalysis;
  timeline: ReplayTimelineEvent[];
  onSeek: (time: number) => void;
}

const VIEWS: Array<{ value: CoachingView; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "challenges", label: "Challenges" },
  { value: "recoveries", label: "Recoveries" },
  { value: "kickoffs", label: "Kickoffs" },
  { value: "teamplay", label: "Possession & Passing" },
  { value: "goals", label: "Goal Breakdown" },
];

function SeekTime({
  time,
  onSeek,
}: {
  time: number;
  onSeek: (time: number) => void;
}) {
  return (
    <button
      type="button"
      className="coach-time"
      onClick={() => onSeek(Math.max(0, time - 3))}
      aria-label={`Review play at ${formatDuration(time)}`}
    >
      {formatDuration(time)} <span>↗</span>
    </button>
  );
}

function TeamMark({ team }: { team: 0 | 1 }) {
  return (
    <i
      className={`coach-team-mark ${team === 0 ? "is-blue" : "is-orange"}`}
      aria-label={team === 0 ? "Blue team" : "Orange team"}
    />
  );
}

function SummaryView({
  analysis,
  onSeek,
}: {
  analysis: CoachingDataset;
  onSeek: (time: number) => void;
}) {
  return (
    <div className="coach-overview">
      <div className="coach-callout-column">
        <header>
          <span>WHAT HELD UP</span>
          <strong>STRENGTHS</strong>
        </header>
        {analysis.strengths.map((item) => (
          <article className={`coach-callout is-${item.tone}`} key={item.title}>
            <i />
            <div>
              <strong>{item.title}</strong>
              <p>{item.detail}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="coach-callout-column">
        <header>
          <span>NEXT VOD PASS</span>
          <strong>PRIORITIES</strong>
        </header>
        {analysis.priorities.map((item) => (
          <article className={`coach-callout is-${item.tone}`} key={item.title}>
            <i />
            <div>
              <strong>{item.title}</strong>
              <p>{item.detail}</p>
              {item.time !== undefined ? (
                <SeekTime time={item.time} onSeek={onSeek} />
              ) : null}
            </div>
          </article>
        ))}
      </div>
      <section className="coach-player-report">
        <header>
          <span>PLAYER SNAPSHOT</span>
          <strong>DECISION & RECOVERY REPORT</strong>
        </header>
        <div className="coach-player-report__grid">
          {analysis.players.map((player) => (
            <article key={player.playerId}>
              <div>
                <TeamMark team={player.team} />
                <strong>{player.playerName}</strong>
              </div>
              <dl>
                <div>
                  <dt>CONTROL</dt>
                  <dd>{player.controlledSeconds.toFixed(1)}s</dd>
                </div>
                <div>
                  <dt>CHALLENGES</dt>
                  <dd>
                    {player.challengesWon}/{player.challenges}
                  </dd>
                </div>
                <div>
                  <dt>PASSES</dt>
                  <dd>{player.passes}</dd>
                </div>
                <div>
                  <dt>SLOW REC.</dt>
                  <dd>{player.slowRecoveries}</dd>
                </div>
                <div>
                  <dt>BALL DIST.</dt>
                  <dd>{player.averageBallDistanceMeters.toFixed(1)}m</dd>
                </div>
                <div>
                  <dt>TEAM SPACING</dt>
                  <dd>{player.averageTeammateDistanceMeters.toFixed(1)}m</dd>
                </div>
                <div>
                  <dt>BEHIND BALL</dt>
                  <dd>{player.behindBallPercent.toFixed(0)}%</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function ChallengesView({
  analysis,
  onSeek,
}: {
  analysis: CoachingDataset;
  onSeek: (time: number) => void;
}) {
  return (
    <div className="coach-list">
      {analysis.challenges.length ? (
        analysis.challenges.map((challenge) => (
          <article
            className={`coach-row is-${challenge.result.toLowerCase()}`}
            key={challenge.id}
          >
            <TeamMark team={challenge.team} />
            <div className="coach-row__main">
              <strong>{challenge.playerName}</strong>
              <span>
                {challenge.approach} ·{" "}
                {challenge.role
                  ? `${challenge.role.toUpperCase()} MAN`
                  : "ROLE UNCONFIRMED"}
              </span>
            </div>
            <dl>
              <div>
                <dt>RESULT</dt>
                <dd>{challenge.result}</dd>
              </div>
              <div>
                <dt>SPEED</dt>
                <dd>{challenge.speedKph.toFixed(0)} KM/H</dd>
              </div>
              <div>
                <dt>BOOST</dt>
                <dd>{challenge.boost.toFixed(0)}</dd>
              </div>
            </dl>
            <SeekTime time={challenge.time} onSeek={onSeek} />
          </article>
        ))
      ) : (
        <p className="coach-empty">No reliable challenge windows detected.</p>
      )}
    </div>
  );
}

function RecoveriesView({
  analysis,
  onSeek,
}: {
  analysis: CoachingDataset;
  onSeek: (time: number) => void;
}) {
  return (
    <div className="coach-list">
      {analysis.recoveries.length ? (
        analysis.recoveries.map((recovery) => (
          <article
            className={`coach-row is-${recovery.rating.toLowerCase()}`}
            key={recovery.id}
          >
            <TeamMark team={recovery.team} />
            <div className="coach-row__main">
              <strong>{recovery.playerName}</strong>
              <span>LANDING → ROTATION SPEED</span>
            </div>
            <dl>
              <div>
                <dt>RECOVERY</dt>
                <dd>{recovery.recoverySeconds.toFixed(1)}S</dd>
              </div>
              <div>
                <dt>AIR TIME</dt>
                <dd>{recovery.aerialSeconds.toFixed(1)}S</dd>
              </div>
              <div>
                <dt>LANDING BOOST</dt>
                <dd>{recovery.landingBoost.toFixed(0)}</dd>
              </div>
            </dl>
            <b className="coach-rating">{recovery.rating}</b>
            <SeekTime time={recovery.time} onSeek={onSeek} />
          </article>
        ))
      ) : (
        <p className="coach-empty">No qualifying aerial recovery windows.</p>
      )}
    </div>
  );
}

function KickoffsView({
  analysis,
  onSeek,
}: {
  analysis: CoachingDataset;
  onSeek: (time: number) => void;
}) {
  const blueWins = analysis.kickoffs.filter(
    (kickoff) => kickoff.result === "BLUE WIN",
  ).length;
  const orangeWins = analysis.kickoffs.filter(
    (kickoff) => kickoff.result === "ORANGE WIN",
  ).length;
  return (
    <div className="coach-kickoffs">
      <header className="coach-score-strip">
        <span>
          BLUE WINS <strong>{blueWins}</strong>
        </span>
        <i>{analysis.kickoffs.length} KICKOFFS</i>
        <span>
          ORANGE WINS <strong>{orangeWins}</strong>
        </span>
      </header>
      <div className="coach-list">
        {analysis.kickoffs.map((kickoff, index) => (
          <article className="coach-row" key={kickoff.id}>
            <b className="coach-index">KO {index + 1}</b>
            <div className="coach-kickoff-matchup">
              <span>{kickoff.bluePlayer ?? "BLUE UNKNOWN"}</span>
              <i>VS</i>
              <span>{kickoff.orangePlayer ?? "ORANGE UNKNOWN"}</span>
            </div>
            <dl>
              <div>
                <dt>EXIT</dt>
                <dd>{kickoff.ballExitMeters.toFixed(1)}M</dd>
              </div>
              <div>
                <dt>BOOST AFTER 3S</dt>
                <dd>
                  {kickoff.blueBoostAfter?.toFixed(0) ?? "—"} /{" "}
                  {kickoff.orangeBoostAfter?.toFixed(0) ?? "—"}
                </dd>
              </div>
              <div>
                <dt>RESULT</dt>
                <dd>{kickoff.result}</dd>
              </div>
            </dl>
            <SeekTime time={kickoff.time} onSeek={onSeek} />
          </article>
        ))}
      </div>
      <p className="coach-method-note">
        Win/loss uses ball exit direction three seconds after live play starts;
        kickoff mechanic and cheat intent stay as VOD-review decisions.
      </p>
    </div>
  );
}

function TeamplayView({ analysis }: { analysis: CoachingDataset }) {
  return (
    <div className="coach-team-grid">
      {[0, 1].map((rawTeam) => {
        const team = rawTeam as 0 | 1;
        const possession = analysis.possession[team];
        const production = analysis.production[team];
        return (
          <section
            className={`coach-team-card ${team === 0 ? "is-blue" : "is-orange"}`}
            key={team}
          >
            <header>
              <TeamMark team={team} />
              <div>
                <span>{team === 0 ? "BLUE" : "ORANGE"} TEAM</span>
                <strong>POSSESSION & TEAM PLAY</strong>
              </div>
            </header>
            <div className="coach-metric-grid">
              <div>
                <span>CONTROLLED POSSESSIONS</span>
                <strong>{possession.possessions}</strong>
              </div>
              <div>
                <span>AVG CONTROL</span>
                <strong>{possession.averageSeconds.toFixed(1)}S</strong>
              </div>
              <div>
                <span>QUICK TURNOVERS</span>
                <strong>{possession.quickTurnovers}</strong>
              </div>
              <div>
                <span>CONTROLLED PRESSURE</span>
                <strong>{possession.offensivePressureSeconds.toFixed(1)}S</strong>
              </div>
              <div>
                <span>ATTACKING-HALF TIME</span>
                <strong>{possession.territorialPressureSeconds.toFixed(1)}S</strong>
              </div>
              <div>
                <span>COMPLETED PASSES</span>
                <strong>{production.passes}</strong>
              </div>
              <div>
                <span>PASSING CHAINS</span>
                <strong>{production.passingChains}</strong>
              </div>
              <div>
                <span>CENTERS</span>
                <strong>{production.centers}</strong>
              </div>
              <div>
                <span>SHOT CONVERSION</span>
                <strong>{production.conversionPercent.toFixed(0)}%</strong>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function GoalsView({
  analysis,
  onSeek,
}: {
  analysis: CoachingDataset;
  onSeek: (time: number) => void;
}) {
  return (
    <div className="coach-goals">
      {analysis.goals.length ? (
        analysis.goals.map((goal, index) => (
          <article className={`coach-goal is-${goal.severity}`} key={goal.id}>
            <header>
              <span>GOAL {index + 1}</span>
              <strong>{goal.scorer}</strong>
              <SeekTime time={goal.time} onSeek={onSeek} />
            </header>
            <div>
              <p>
                <span>ATTACK LEAD-IN</span>
                {goal.leadIn}
              </p>
              <p>
                <span>DEFENSIVE REVIEW</span>
                {goal.defensiveContext}
              </p>
            </div>
          </article>
        ))
      ) : (
        <p className="coach-empty">No goals recorded in this replay.</p>
      )}
    </div>
  );
}

export const CoachingAnalysis = memo(function CoachingAnalysis({
  dataset,
  tactical,
  rotations,
  timeline,
  onSeek,
}: CoachingAnalysisProps) {
  const [view, setView] = useState<CoachingView>("overview");
  const analysis = useMemo(
    () => analyzeCoaching(dataset, tactical, rotations, timeline),
    [dataset, rotations, tactical, timeline],
  );
  return (
    <section className="coach-lab">
      <header className="coach-lab__head">
        <div>
          <span>DECISION SUPPORT · ACTIVE PLAY</span>
          <strong>COACH LAB</strong>
        </div>
      </header>
      <nav className="coach-lab__nav" aria-label="Coaching analysis section">
        {VIEWS.map((item) => (
          <button
            type="button"
            className={view === item.value ? "is-active" : ""}
            aria-pressed={view === item.value}
            key={item.value}
            onClick={() => setView(item.value)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {view === "overview" ? (
        <SummaryView analysis={analysis} onSeek={onSeek} />
      ) : view === "challenges" ? (
        <ChallengesView analysis={analysis} onSeek={onSeek} />
      ) : view === "recoveries" ? (
        <RecoveriesView analysis={analysis} onSeek={onSeek} />
      ) : view === "kickoffs" ? (
        <KickoffsView analysis={analysis} onSeek={onSeek} />
      ) : view === "teamplay" ? (
        <TeamplayView analysis={analysis} />
      ) : (
        <GoalsView analysis={analysis} onSeek={onSeek} />
      )}
    </section>
  );
});
