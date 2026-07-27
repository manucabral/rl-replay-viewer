import { memo, useEffect, useRef, useState } from "react";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import type {
  TacticalAnalysis,
  TacticalEventKind,
} from "../lib/tacticalAnalysis";
import { formatDuration } from "../lib/replays";

type HeatmapLayer = "off" | "blue" | "orange" | "ball" | "pressure";

interface TacticalMapProps {
  dataset: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  currentTime: number;
  onSeek: (time: number) => void;
}

const MAP_WIDTH = 420;
const MAP_HEIGHT = 560;
const FIELD_X = 34;
const FIELD_Y = 26;
const FIELD_WIDTH = MAP_WIDTH - FIELD_X * 2;
const FIELD_HEIGHT = MAP_HEIGHT - FIELD_Y * 2;
const EVENT_LABELS: Record<TacticalEventKind, string> = {
  turnover: "RECOVERY",
  pass: "PASS",
  challenge: "CHALLENGE",
  center: "CENTER",
  double_commit: "DOUBLE COMMIT",
};

function sampleBase(
  samples: Float32Array,
  stride: number,
  time: number,
): number {
  const count = samples.length / stride;
  if (count <= 1) return 0;
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (samples[middle * stride] <= time) low = middle;
    else high = middle - 1;
  }
  return low * stride;
}

function fieldPoint(x: number, z: number): [number, number] {
  return [
    FIELD_X + ((x + 4096) / 8192) * FIELD_WIDTH,
    FIELD_Y + ((5120 - z) / 10240) * FIELD_HEIGHT,
  ];
}

function heatColor(layer: HeatmapLayer, intensity: number): string {
  if (layer === "blue") return `rgba(38,185,255,${intensity * 0.72})`;
  if (layer === "orange") return `rgba(255,122,26,${intensity * 0.72})`;
  if (layer === "ball") return `rgba(255,255,225,${intensity * 0.62})`;
  return `rgba(255,70,93,${intensity * 0.68})`;
}

function drawMap(
  canvas: HTMLCanvasElement,
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  currentTime: number,
  layer: HeatmapLayer,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);
  context.fillStyle = "#04090c";
  context.fillRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

  context.save();
  context.beginPath();
  context.roundRect(FIELD_X, FIELD_Y, FIELD_WIDTH, FIELD_HEIGHT, 62);
  context.clip();
  context.fillStyle = "#0a1717";
  context.fillRect(FIELD_X, FIELD_Y, FIELD_WIDTH, FIELD_HEIGHT);

  if (layer !== "off") {
    const heatmap = tactical.heatmaps[layer];
    const maximum = Math.max(1, tactical.heatmaps.maxima[layer]);
    const cellWidth = FIELD_WIDTH / tactical.heatmaps.columns;
    const cellHeight = FIELD_HEIGHT / tactical.heatmaps.rows;
    for (let row = 0; row < tactical.heatmaps.rows; row += 1) {
      for (let column = 0; column < tactical.heatmaps.columns; column += 1) {
        const value =
          heatmap[row * tactical.heatmaps.columns + column] / maximum;
        if (value < 0.025) continue;
        context.fillStyle = heatColor(layer, Math.sqrt(value));
        context.fillRect(
          FIELD_X + column * cellWidth,
          FIELD_Y + (tactical.heatmaps.rows - row - 1) * cellHeight,
          cellWidth + 1,
          cellHeight + 1,
        );
      }
    }
  }

  context.strokeStyle = "rgba(202,231,226,.34)";
  context.lineWidth = 2;
  context.strokeRect(FIELD_X, FIELD_Y, FIELD_WIDTH, FIELD_HEIGHT);
  context.beginPath();
  context.moveTo(FIELD_X, MAP_HEIGHT / 2);
  context.lineTo(FIELD_X + FIELD_WIDTH, MAP_HEIGHT / 2);
  context.stroke();
  context.beginPath();
  context.arc(MAP_WIDTH / 2, MAP_HEIGHT / 2, 42, 0, Math.PI * 2);
  context.stroke();
  context.strokeRect(MAP_WIDTH / 2 - 74, FIELD_Y, 148, 78);
  context.strokeRect(
    MAP_WIDTH / 2 - 74,
    FIELD_Y + FIELD_HEIGHT - 78,
    148,
    78,
  );
  context.restore();

  const ballBase = sampleBase(
    dataset.ball,
    dataset.ballStride,
    currentTime,
  );
  const [ballX, ballY] = fieldPoint(
    dataset.ball[ballBase + 1] || 0,
    dataset.ball[ballBase + 3] || 0,
  );
  for (const track of dataset.players) {
    const base = sampleBase(track.samples, track.stride, currentTime);
    const [x, y] = fieldPoint(
      track.samples[base + 1] || 0,
      track.samples[base + 3] || 0,
    );
    context.beginPath();
    context.arc(x, y, 10, 0, Math.PI * 2);
    context.fillStyle = track.team === 1 ? "#ff7a1a" : "#26b9ff";
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = "#071014";
    context.stroke();
    context.fillStyle = "#dce8eb";
    context.font = '600 12px "Oxanium Variable", sans-serif';
    context.fillText(track.name.slice(0, 10), x + 14, y + 4);
  }
  context.beginPath();
  context.arc(ballX, ballY, 7, 0, Math.PI * 2);
  context.fillStyle = "#f5f7ed";
  context.fill();
  context.strokeStyle = "#071014";
  context.lineWidth = 2;
  context.stroke();
}

export const TacticalMap = memo(function TacticalMap({
  dataset,
  tactical,
  currentTime,
  onSeek,
}: TacticalMapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [layer, setLayer] = useState<HeatmapLayer>("pressure");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) drawMap(canvas, dataset, tactical, currentTime, layer);
  }, [currentTime, dataset, layer, tactical]);

  return (
    <div className="tactical-dashboard">
      <section className="tactical-map">
        <header>
          <span>LIVE POSITIONING</span>
          <strong>TACTICAL MAP</strong>
        </header>
        <canvas
          ref={canvasRef}
          width={MAP_WIDTH}
          height={MAP_HEIGHT}
          aria-label="Synchronized 2D tactical map"
        />
        <div className="heatmap-switcher" aria-label="Heatmap layer">
          {(
            [
              ["off", "LIVE"],
              ["blue", "BLUE"],
              ["orange", "ORANGE"],
              ["ball", "BALL"],
              ["pressure", "PRESSURE"],
            ] as Array<[HeatmapLayer, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              className={layer === value ? "is-active" : ""}
              onClick={() => setLayer(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="tactical-intelligence">
        <div className="possession-card">
          <span>ESTIMATED POSSESSION</span>
          <div>
            <strong>
              {tactical.possession.bluePercent.toFixed(0)}
              <small>%</small>
            </strong>
            <i>
              <b
                style={{
                  width: `${tactical.possession.bluePercent}%`,
                }}
              />
            </i>
            <strong>
              {tactical.possession.orangePercent.toFixed(0)}
              <small>%</small>
            </strong>
          </div>
        </div>
        <header className="detected-plays__head">
          <span>WORKER DETECTION</span>
          <strong>PLAYS · {tactical.events.length}</strong>
        </header>
        <div className="detected-plays">
          {tactical.events.length ? (
            tactical.events.map((event) => (
              <button
                key={event.id}
                className={event.team === 1 ? "is-orange" : "is-blue"}
                onClick={() => onSeek(Math.max(0, event.time - 1.5))}
              >
                <i>{EVENT_LABELS[event.kind]}</i>
                <span>
                  <strong>{event.label}</strong>
                  <small>
                    CONFIDENCE {Math.round(event.confidence * 100)}%
                  </small>
                </span>
                <time>{formatDuration(event.time)}</time>
              </button>
            ))
          ) : (
            <p>No plays with sufficient confidence were detected.</p>
          )}
        </div>
      </section>
    </div>
  );
});
