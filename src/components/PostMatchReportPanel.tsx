import { memo, useEffect, useRef, useState } from "react";
import type {
  PostMatchReport,
  ReportSignal,
} from "../lib/postMatchReport";
import type { TacticalAnalysis } from "../lib/tacticalAnalysis";
import { formatDuration } from "../lib/replays";

interface PostMatchReportPanelProps {
  report: PostMatchReport;
  tactical: TacticalAnalysis;
  onSeek: (time: number) => void;
}

type ReportHeatmap = "blue" | "orange" | "ball" | "pressure";

function drawReportHeatmap(
  canvas: HTMLCanvasElement,
  tactical: TacticalAnalysis,
  layer: ReportHeatmap,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#071113";
  context.fillRect(0, 0, width, height);
  const values = tactical.heatmaps[layer];
  const maximum = Math.max(1, tactical.heatmaps.maxima[layer]);
  const cellWidth = width / tactical.heatmaps.columns;
  const cellHeight = height / tactical.heatmaps.rows;
  const rgb =
    layer === "blue"
      ? "38,185,255"
      : layer === "orange"
        ? "255,122,26"
        : layer === "ball"
          ? "238,244,224"
          : "255,70,93";
  for (let row = 0; row < tactical.heatmaps.rows; row += 1) {
    for (let column = 0; column < tactical.heatmaps.columns; column += 1) {
      const intensity =
        values[row * tactical.heatmaps.columns + column] / maximum;
      if (intensity < 0.025) continue;
      context.fillStyle = `rgba(${rgb},${Math.sqrt(intensity) * 0.78})`;
      context.fillRect(
        column * cellWidth,
        height - (row + 1) * cellHeight,
        cellWidth + 1,
        cellHeight + 1,
      );
    }
  }
  context.strokeStyle = "rgba(215,236,231,.36)";
  context.lineWidth = 1;
  context.strokeRect(0.5, 0.5, width - 1, height - 1);
  context.beginPath();
  context.moveTo(0, height / 2);
  context.lineTo(width, height / 2);
  context.stroke();
  context.beginPath();
  context.arc(width / 2, height / 2, 18, 0, Math.PI * 2);
  context.stroke();
}

function SignalList({
  title,
  signals,
  onSeek,
}: {
  title: string;
  signals: ReportSignal[];
  onSeek: (time: number) => void;
}) {
  return (
    <section className="report-signals">
      <header>{title}</header>
      {signals.length ? (
        signals.map((signal, index) => (
          <button
            key={`${signal.label}-${index}`}
            className={`is-${signal.tone}`}
            disabled={signal.time === undefined}
            onClick={() => signal.time !== undefined && onSeek(signal.time)}
          >
            <i />
            <span>
              <strong>{signal.label}</strong>
              <small>{signal.detail}</small>
            </span>
            {signal.time === undefined ? null : (
              <time>{formatDuration(signal.time)}</time>
            )}
          </button>
        ))
      ) : (
        <p>No signals with sufficient confidence.</p>
      )}
    </section>
  );
}

export const PostMatchReportPanel = memo(function PostMatchReportPanel({
  report,
  tactical,
  onSeek,
}: PostMatchReportPanelProps) {
  const [selectedPlayer, setSelectedPlayer] = useState(
    () => report.players[0]?.playerId ?? "",
  );
  const [heatmap, setHeatmap] = useState<ReportHeatmap>("pressure");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const player =
    report.players.find((candidate) => candidate.playerId === selectedPlayer) ??
    report.players[0];

  useEffect(() => {
    if (canvasRef.current) {
      drawReportHeatmap(canvasRef.current, tactical, heatmap);
    }
  }, [heatmap, tactical]);

  return (
    <div className="post-match-report">
      <section className="report-hero">
        <div>
          <span>POST-MATCH REPORT · LOCAL ANALYSIS</span>
          <strong>{report.headline}</strong>
          <p>{report.summary}</p>
        </div>
        <b>
          {report.teamComparison.verdict}
          <small>
            {report.teamComparison.blueScore.toFixed(1)}–{report.teamComparison.orangeScore.toFixed(1)}
          </small>
        </b>
      </section>
      <section className="report-comparison" aria-label="Team performance comparison">
        {report.teamComparison.categories.map((category) => (
          <article key={category.id} title={category.explanation}>
            <span>{category.label}</span>
            <strong>{category.blue.toFixed(0)}</strong>
            <i><b style={{ width: `${category.blue}%` }} /><em style={{ width: `${category.orange}%` }} /></i>
            <strong>{category.orange.toFixed(0)}</strong>
            <small>{category.weight}%</small>
          </article>
        ))}
      </section>

      <div className="report-overview">
        <div className="report-heatmap">
          <canvas
            ref={canvasRef}
            width="180"
            height="230"
            aria-label={`Post-match heatmap: ${heatmap}`}
          />
          <div>
            {(
              [
                ["pressure", "NEAR-BALL"],
                ["blue", "BLUE"],
                ["orange", "ORANGE"],
                ["ball", "BALL"],
              ] as Array<[ReportHeatmap, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                className={heatmap === value ? "is-active" : ""}
                onClick={() => setHeatmap(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="report-team-signals">
          <SignalList
            title="MATCH STRENGTHS"
            signals={report.strengths}
            onSeek={onSeek}
          />
          <SignalList
            title="RISKS DETECTED"
            signals={report.errors}
            onSeek={onSeek}
          />
        </div>
      </div>

      {player ? (
        <section className="player-report">
          <header>
            <label>
              PLAYER REPORT
              <select
                value={player.playerId}
                onChange={(event) => setSelectedPlayer(event.target.value)}
              >
                {report.players.map((candidate) => (
                  <option key={candidate.playerId} value={candidate.playerId}>
                    {candidate.playerName}
                  </option>
                ))}
              </select>
            </label>
            <div className={player.team === 1 ? "is-orange" : "is-blue"}>
              <b>{player.nativeScore}</b>
              <span>RL SCORE</span>
            </div>
            <small>
              {player.averageSpeedKph} KM/H AVG · {player.lowBoostPercent}%
              TIME WITH LOW BOOST
            </small>
          </header>
          <div className="player-report__columns">
            <SignalList
              title="STRENGTHS"
              signals={player.strengths}
              onSeek={onSeek}
            />
            <SignalList
              title="ERRORS / RISKS"
              signals={player.errors}
              onSeek={onSeek}
            />
          </div>
          <div className="report-recommendations">
            <span>NEXT STEPS</span>
            {player.recommendations.map((recommendation, index) => (
              <p key={recommendation}>
                <b>{String(index + 1).padStart(2, "0")}</b>
                {recommendation}
              </p>
            ))}
          </div>
        </section>
      ) : null}

      <section className="report-moments">
        <header>KEY MOMENTS</header>
        <div>
          {report.moments.map((moment) => (
            <button
              key={moment.id}
              className={`${moment.team === 1 ? "is-orange" : "is-blue"} is-${moment.tone}`}
              onClick={() => onSeek(Math.max(0, moment.time - 1.5))}
            >
              <time>{formatDuration(moment.time)}</time>
              <span>
                <strong>{moment.label}</strong>
                <small>{moment.detail}</small>
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
});
