import { memo, useMemo, useState } from "react";
import type {
  RotationAnalysis,
  RotationFinding,
} from "../lib/rotationAnalysis";
import type {
  TacticalAnalysis,
  TacticalPlay,
} from "../lib/tacticalAnalysis";
import { formatDuration } from "../lib/replays";

export interface GuidedReviewRequest {
  id: string;
  label: string;
  start: number;
  end: number;
  playerId: string | null;
  speed: 0.5 | 1;
  loop: boolean;
}

interface GuidedReviewProps {
  tactical: TacticalAnalysis;
  rotations: RotationAnalysis;
  duration: number;
  activeReviewId: string | null;
  onReview: (request: GuidedReviewRequest) => void;
}

function playRequest(
  play: TacticalPlay,
  speed: 0.5 | 1,
  loop: boolean,
): GuidedReviewRequest {
  return {
    id: play.id,
    label: play.title,
    start: play.start,
    end: play.end,
    playerId: play.playerIds[0] ?? null,
    speed,
    loop,
  };
}

function findingRequest(
  finding: RotationFinding,
  duration: number,
  speed: 0.5 | 1,
  loop: boolean,
): GuidedReviewRequest {
  return {
    id: finding.id,
    label: finding.label,
    start: Math.max(0, finding.time - 4),
    end: Math.min(duration, finding.time + 4),
    playerId: finding.playerIds[0] ?? null,
    speed,
    loop,
  };
}

export const GuidedReview = memo(function GuidedReview({
  tactical,
  rotations,
  duration,
  activeReviewId,
  onReview,
}: GuidedReviewProps) {
  const [speed, setSpeed] = useState<0.5 | 1>(0.5);
  const [loop, setLoop] = useState(false);
  const resolvedContacts = useMemo(
    () => tactical.contacts.filter((contact) => contact.playerId),
    [tactical.contacts],
  );
  const highConfidenceContacts = useMemo(
    () =>
      tactical.contacts.filter(
        (contact) => contact.playerId && contact.confidence >= 0.72,
      ),
    [tactical.contacts],
  );

  return (
    <div className="guided-review">
      <header className="guided-review__hero">
        <div>
          <span>COACH REVIEW</span>
          <strong>GUIDED REVIEW</strong>
          <p>
            Jumps to the start, enables the director, plays the interval and
            pauses at the end.
          </p>
        </div>
        <div className="review-options">
          <span>SPEED</span>
          <button
            className={speed === 0.5 ? "is-active" : ""}
            onClick={() => setSpeed(0.5)}
          >
            0.5×
          </button>
          <button
            className={speed === 1 ? "is-active" : ""}
            onClick={() => setSpeed(1)}
          >
            1×
          </button>
          <button
            className={loop ? "is-active" : ""}
            aria-pressed={loop}
            onClick={() => setLoop((current) => !current)}
          >
            ↻ LOOP
          </button>
        </div>
      </header>

      <section className="contact-truth">
        <div>
          <span>FILE CONTACTS</span>
          <strong>{tactical.contacts.length}</strong>
        </div>
        <div>
          <span>HIGH CONFIDENCE</span>
          <strong>{highConfidenceContacts.length}</strong>
        </div>
        <p>
          {resolvedContacts.length} player attributions resolved. Native time
          and team remain recorded facts; player attribution may be positional.
        </p>
      </section>

      <section className="rotation-summary">
        <header>
          <span>ROTATIONAL ROLES</span>
          <strong>{rotations.findings.length} REVIEW CANDIDATES</strong>
        </header>
        <div>
          {rotations.players.map((player) => {
            const total = Math.max(
              0.01,
              player.firstSeconds + player.secondSeconds + player.thirdSeconds,
            );
            return (
              <article
                key={player.playerId}
                className={player.team === 1 ? "is-orange" : "is-blue"}
              >
                <strong>{player.playerName}</strong>
                <div>
                  <i
                    className="is-first"
                    style={{ width: `${(player.firstSeconds / total) * 100}%` }}
                  />
                  <i
                    className="is-second"
                    style={{ width: `${(player.secondSeconds / total) * 100}%` }}
                  />
                  <i
                    className="is-third"
                    style={{ width: `${(player.thirdSeconds / total) * 100}%` }}
                  />
                </div>
                <small>{player.transitions} ROLE CHANGES</small>
              </article>
            );
          })}
        </div>
        <footer>
          <span className="is-first">1ST MAN</span>
          <span className="is-second">2ND MAN</span>
          <span className="is-third">LAST</span>
        </footer>
      </section>

      <div className="review-queue">
        <section>
          <header>
            <span>ROTATION REVIEW</span>
            <strong>{rotations.findings.length}</strong>
          </header>
          {rotations.findings.length ? (
            rotations.findings.map((finding) => (
              <button
                key={finding.id}
                className={`${finding.team === 1 ? "is-orange" : "is-blue"}${
                  activeReviewId === finding.id ? " is-active" : ""
                }`}
                onClick={() =>
                  onReview(findingRequest(finding, duration, speed, loop))
                }
              >
                <time>{formatDuration(finding.time)}</time>
                <span>
                  <strong>{finding.label}</strong>
                  <small>{finding.detail}</small>
                </span>
                <i>REVIEW ▶</i>
              </button>
            ))
          ) : (
            <p>No rotation candidates cleared the reliability gates.</p>
          )}
        </section>

        <section>
          <header>
            <span>REVIEW SEQUENCES</span>
            <strong>{tactical.plays.length}</strong>
          </header>
          {tactical.plays.map((play) => (
            <button
              key={play.id}
              className={`${play.team === 1 ? "is-orange" : "is-blue"}${
                activeReviewId === play.id ? " is-active" : ""
              }`}
              onClick={() => onReview(playRequest(play, speed, loop))}
            >
              <time>{formatDuration(play.start)}</time>
              <span>
                <strong>{play.title}</strong>
                <small>{play.summary}</small>
              </span>
              <i>REVIEW ▶</i>
            </button>
          ))}
        </section>
      </div>
    </div>
  );
});
