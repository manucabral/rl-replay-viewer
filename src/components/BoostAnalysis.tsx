import { memo, useMemo } from "react";
import type { ReplayModel } from "@rlrml/player";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import type { TacticalAnalysis } from "../lib/tacticalAnalysis";
import { deriveReplayStats } from "../lib/replayStats";
import {
  computeBoostProfiles,
  resolveBoostEfficiency,
  sampleSeries,
} from "../lib/playerInsights";
import { Sparkline } from "./Sparkline";

interface BoostAnalysisProps {
  replay: ReplayModel;
  analysis: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
}

function boostRead(
  lowPercent: number,
  zeroPercent: number,
  efficiencyPercent: number,
  smallShare: number,
  ignoredSmallPads: number,
  bigBoostDetours: number,
) {
  if (bigBoostDetours >= 2) {
    return {
      tone: "review",
      label: "BIG-BOOST DETOURS",
      detail: "Multiple full-boost routes increased distance from the play.",
    };
  }
  if (ignoredSmallPads >= 4) {
    return {
      tone: "watch",
      label: "PADS MISSED",
      detail: "Several available small pads were crossed while boost was low.",
    };
  }
  if (zeroPercent >= 12) {
    return {
      tone: "review",
      label: "BOOST STARVED",
      detail: "Too much active play at 0 boost. Review routes before the next challenge.",
    };
  }
  if (efficiencyPercent < 75) {
    return {
      tone: "review",
      label: "HIGH OVERFILL",
      detail: "Pad value was frequently lost at the 100-boost cap.",
    };
  }
  if (lowPercent >= 30) {
    return {
      tone: "watch",
      label: "LOW-BOOST LOAD",
      detail: "Long periods below 25 boost can limit recoveries and challenge cover.",
    };
  }
  if (smallShare >= 60) {
    return {
      tone: "good",
      label: "SMALL-PAD ROUTE",
      detail: "Most pickups came from small pads, supporting rotation without leaving the play.",
    };
  }
  return {
    tone: "good",
    label: "BALANCED SUPPLY",
    detail: "No strong boost-management warning in the available replay data.",
  };
}

export const BoostAnalysis = memo(function BoostAnalysis({
  replay,
  analysis,
  tactical,
}: BoostAnalysisProps) {
  const stats = useMemo(() => deriveReplayStats(replay), [replay]);
  const profiles = useMemo(
    () => computeBoostProfiles(analysis, tactical),
    [analysis, tactical],
  );
  const efficiency = useMemo(
    () => resolveBoostEfficiency(replay, analysis, tactical),
    [analysis, replay, tactical],
  );
  const tracks = useMemo(
    () => new Map(analysis.players.map((track) => [track.id, track])),
    [analysis.players],
  );

  const teamTotals = [0, 1].map((team) => {
    const players = stats.filter(
      (player) => (player.isTeamZero ? 0 : 1) === team,
    );
    const used = players.reduce((total, player) => total + player.boostUsed, 0);
    const pads = players.reduce(
      (total, player) => total + player.boostPickups,
      0,
    );
    const low =
      players.reduce(
        (total, player) => total + (profiles[player.id]?.lowBoostPercent ?? 0),
        0,
      ) / Math.max(1, players.length);
    return { team, used, pads, low };
  });

  return (
    <div className="boost-analysis">
      <header className="boost-analysis__hero">
        <div>
          <span>BOOST MANAGEMENT</span>
          <strong>BOOST & PAD PATHING</strong>
          <p>
            Read supply first: how often each player was low, where boost came
            from, and how much pad value was actually kept.
          </p>
        </div>
        <div className="boost-team-summary">
          {teamTotals.map((team) => (
            <article
              key={team.team}
              className={team.team === 1 ? "is-orange" : "is-blue"}
            >
              <span>{team.team === 1 ? "ORANGE" : "BLUE"}</span>
              <strong>{team.used}</strong>
              <small>
                BOOST USED · {team.pads} PADS · {team.low.toFixed(0)}% LOW
              </small>
            </article>
          ))}
        </div>
      </header>

      <section className="boost-analysis__guide" aria-label="Boost metric guide">
        <div>
          <strong>LOW BOOST</strong>
          <span>Time below 25 during active play.</span>
        </div>
        <div>
          <strong>PAD VALUE KEPT</strong>
          <span>Collected boost after removing overfill at the 100 cap.</span>
        </div>
        <div>
          <strong>SMALL-PAD SHARE</strong>
          <span>How much the route relied on 12-boost pads.</span>
        </div>
      </section>

      <div className="boost-player-list">
        {stats.map((player) => {
          const profile = profiles[player.id];
          const pads = efficiency[player.id];
          const track = tracks.get(player.id);
          const smallShare = pads
            ? (pads.smallPadPickups /
                Math.max(1, pads.smallPadPickups + pads.bigPadPickups)) *
              100
            : 0;
          const read = boostRead(
            profile?.lowBoostPercent ?? 0,
            profile?.zeroBoostPercent ?? 0,
            pads?.efficiencyPercent ?? 100,
            smallShare,
            pads?.ignoredSmallPads ?? 0,
            pads?.bigBoostDetours ?? 0,
          );
          return (
            <article
              className={`boost-player-card${
                player.isTeamZero ? " is-blue" : " is-orange"
              }`}
              key={player.id}
            >
              <header>
                <div>
                  <span>{player.isTeamZero ? "BLUE" : "ORANGE"}</span>
                  <strong>{player.name}</strong>
                </div>
                <b>{profile?.averageBoost.toFixed(0) ?? "0"} AVG BOOST</b>
              </header>
              <div className="boost-player-card__metrics">
                <div>
                  <span>LOW BOOST TIME</span>
                  <strong>{profile?.lowBoostPercent.toFixed(0) ?? "0"}%</strong>
                </div>
                <div>
                  <span>PAD VALUE KEPT</span>
                  <strong>{pads?.efficiencyPercent.toFixed(0) ?? "—"}%</strong>
                </div>
                <div>
                  <span>EMPTY TIME</span>
                  <strong>{profile?.zeroBoostPercent.toFixed(0) ?? "0"}%</strong>
                </div>
                <div>
                  <span>BOOST USED</span>
                  <strong>{profile?.boostUsed.toFixed(0) ?? player.boostUsed}</strong>
                </div>
                <div>
                  <span>BOOST / PRESSURE SEC</span>
                  <strong>{profile?.boostPerPressureSecond.toFixed(1) ?? "0.0"}</strong>
                </div>
                <div>
                  <span>LOW BOOST SECONDS</span>
                  <strong>{profile?.lowBoostSeconds.toFixed(1) ?? "0.0"}s</strong>
                </div>
              </div>
              <div
                className="boost-range-bar"
                aria-label={`Boost ranges for ${player.name}`}
              >
                {(profile?.rangePercents ?? [0, 0, 0, 0]).map(
                  (value, index) => (
                    <i
                      key={index}
                      className={`is-range-${index}`}
                      style={{ width: `${value}%` }}
                      title={`${index * 25}–${index === 3 ? 100 : index * 25 + 25}: ${value.toFixed(0)}%`}
                    />
                  ),
                )}
              </div>
              <div className="boost-player-card__route">
                <span>
                  <b>{pads?.smallPadPickups ?? 0}</b> SMALL
                </span>
                <span>
                  <b>{pads?.bigPadPickups ?? 0}</b> BIG
                </span>
                <span>
                  <b>{smallShare.toFixed(0)}%</b> SMALL-PAD SHARE
                </span>
                <span>
                  <b>{pads?.wastedUnits.toFixed(0) ?? "0"}</b> BOOST OVERFILL
                </span>
                <span>
                  <b>{pads?.ignoredSmallPads ?? 0}</b> SMALL PADS MISSED
                </span>
                <span>
                  <b>{pads?.usefulStolenBigPads ?? 0}/{pads?.stolenBigPads ?? 0}</b> USEFUL STEALS
                </span>
                <span>
                  <b>{pads?.bigBoostDetours ?? 0}</b> BIG-PAD DETOURS
                </span>
                {track ? (
                  <Sparkline
                    values={sampleSeries(track, "boost", 70)}
                    max={100}
                    color={player.isTeamZero ? "#26b9ff" : "#ff7a1a"}
                    width={120}
                    height={28}
                  />
                ) : null}
              </div>
              <div className={`boost-player-card__read is-${read.tone}`}>
                <strong>{read.label}</strong>
                <span>{read.detail}</span>
              </div>
            </article>
          );
        })}
      </div>
      <footer className="boost-analysis__note">
        Boost reads are review signals, not grades. Check whether a low-boost
        moment affected the next challenge, recovery or last-man decision.
      </footer>
    </div>
  );
});
