import { memo, useEffect, useRef, useState } from "react";
import type { ReplayAnalysisDataset } from "../lib/binaryMotion";
import type {
  TacticalAnalysis,
  TacticalEventKind,
} from "../lib/tacticalAnalysis";
import { formatDuration } from "../lib/replays";
import { useTelestrator } from "../hooks/useTelestrator";
import { isReplayTimeLive } from "../lib/livePlay";

type HeatmapLayer =
  | "off"
  | "control"
  | "blue"
  | "orange"
  | "ball"
  | "pressure"
  | "player";
type PathLayer = "off" | "ball" | "players" | "all";
type MapFocus = "all" | "blue" | "orange" | string;

interface TacticalMapProps {
  dataset: ReplayAnalysisDataset;
  tactical: TacticalAnalysis;
  currentTime: number;
  onSeek: (time: number) => void;
}

const MAP_WIDTH = 520;
const MAP_HEIGHT = 660;
const FIELD_X = 40;
const FIELD_Y = 30;
const FIELD_WIDTH = MAP_WIDTH - FIELD_X * 2;
const FIELD_HEIGHT = MAP_HEIGHT - FIELD_Y * 2;
export const RECENT_PATH_SECONDS = 10;

export function recentPathSampleRange(
  samples: Float32Array,
  stride: number,
  currentTime: number,
): [number, number] {
  const startTime = Math.max(0, currentTime - RECENT_PATH_SECONDS);
  const endIndex = Math.floor(sampleBase(samples, stride, currentTime) / stride);
  const startIndex = Math.max(
    0,
    Math.min(
      Math.floor(sampleBase(samples, stride, startTime) / stride),
      endIndex,
    ),
  );
  return [startIndex, endIndex];
}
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

function padAvailableAt(
  events: Array<{ time: number; available: boolean }>,
  time: number,
): boolean {
  if (!events.length) return true;
  let available = true;
  for (const event of events) {
    if (event.time > time) break;
    available = event.available;
  }
  return available;
}

const HEATMAP_RGB: Record<Exclude<HeatmapLayer, "off">, string> = {
  blue: "38,185,255",
  orange: "255,122,26",
  ball: "255,255,225",
  pressure: "255,70,93",
  player: "150,255,170",
  control: "90,232,179",
};

function heatColor(layer: HeatmapLayer, intensity: number): string {
  const rgb = HEATMAP_RGB[layer as Exclude<HeatmapLayer, "off">] ?? "255,255,255";
  return `rgba(${rgb},${intensity})`;
}

function heatmapValues(
  tactical: TacticalAnalysis,
  layer: HeatmapLayer,
  playerId: string | null,
): { values: number[]; maximum: number } | null {
  if (layer === "off") return null;
  if (layer === "control") {
    const values = tactical.heatmaps.blue.map(
      (value, index) => value + (tactical.heatmaps.orange[index] ?? 0),
    );
    return { values, maximum: Math.max(1, ...values) };
  }
  if (layer === "player") {
    if (!playerId) return null;
    const values = tactical.heatmaps.players[playerId];
    if (!values) return null;
    return { values, maximum: Math.max(1, tactical.heatmaps.maxima.players[playerId] ?? 0) };
  }
  return {
    values: tactical.heatmaps[layer],
    maximum: Math.max(1, tactical.heatmaps.maxima[layer]),
  };
}

const PLAYER_COLORS = {
  blue: ["#26b9ff", "#68dbff", "#178cdf", "#99ecff"],
  orange: ["#ff7a1a", "#ffac45", "#df4d12", "#ffd07b"],
} as const;

function playerColor(team: number, teamIndex: number): string {
  const palette = team === 1 ? PLAYER_COLORS.orange : PLAYER_COLORS.blue;
  return palette[teamIndex % palette.length];
}

function drawRecentMotionPath(
  context: CanvasRenderingContext2D,
  samples: Float32Array,
  stride: number,
  color: string,
  width: number,
  dataset: ReplayAnalysisDataset,
  currentTime: number,
  opacity = 1,
  arrow = true,
) {
  const count = Math.floor(samples.length / stride);
  if (count < 2) return;
  const startTime = Math.max(0, currentTime - RECENT_PATH_SECONDS);
  const [startIndex, endIndex] = recentPathSampleRange(
    samples,
    stride,
    currentTime,
  );
  let lastPoint: [number, number] | null = null;
  let previousPoint: [number, number] | null = null;
  for (let index = startIndex + 1; index <= endIndex; index += 1) {
    const base = index * stride;
    const previousBase = (index - 1) * stride;
    const time = samples[base] || 0;
    if (
      time > currentTime ||
      !isReplayTimeLive(dataset, time) ||
      !isReplayTimeLive(dataset, samples[previousBase] || 0)
    ) continue;
    const from = fieldPoint(
      samples[previousBase + 1] || 0,
      samples[previousBase + 3] || 0,
    );
    const to = fieldPoint(samples[base + 1] || 0, samples[base + 3] || 0);
    const age = Math.max(0, Math.min(1, (time - startTime) / RECENT_PATH_SECONDS));
    context.beginPath();
    context.moveTo(from[0], from[1]);
    context.lineTo(to[0], to[1]);
    context.strokeStyle = color;
    context.globalAlpha = opacity * (0.08 + age * 0.82);
    context.lineWidth = width;
    context.lineCap = "round";
    context.stroke();
    previousPoint = from;
    lastPoint = to;
  }
  context.globalAlpha = 1;
  if (arrow && lastPoint && previousPoint) {
    const angle = Math.atan2(
      lastPoint[1] - previousPoint[1],
      lastPoint[0] - previousPoint[0],
    );
    context.save();
    context.translate(lastPoint[0], lastPoint[1]);
    context.rotate(angle);
    context.beginPath();
    context.moveTo(10, 0);
    context.lineTo(-5, -5);
    context.lineTo(-2, 0);
    context.lineTo(-5, 5);
    context.closePath();
    context.fillStyle = color;
    context.globalAlpha = opacity;
    context.fill();
    context.restore();
  }
}

/**
 * The heatmap + field lines only change when the layer/player selection or
 * the tactical analysis itself changes — never on every playback frame. This
 * used to be redrawn (including the blur pass) on every `currentTime` tick,
 * which meant a full heatmap recompute + blur ~60 times a second during
 * playback for no visual benefit. Splitting it into its own static layer
 * means the expensive path only runs when it actually needs to.
 */
function drawStaticLayer(
  canvas: HTMLCanvasElement,
  scratchCanvasRef: { current: HTMLCanvasElement | null },
  dataset: ReplayAnalysisDataset,
  tactical: TacticalAnalysis,
  layer: HeatmapLayer,
  playerId: string | null,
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

  const source = heatmapValues(tactical, layer, playerId);
  if (source) {
    if (!scratchCanvasRef.current) {
      scratchCanvasRef.current = document.createElement("canvas");
    }
    const heatLayerCanvas = scratchCanvasRef.current;
    heatLayerCanvas.width = MAP_WIDTH;
    heatLayerCanvas.height = MAP_HEIGHT;
    const heatContext = heatLayerCanvas.getContext("2d")!;
    heatContext.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);
    const cellWidth = FIELD_WIDTH / tactical.heatmaps.columns;
    const cellHeight = FIELD_HEIGHT / tactical.heatmaps.rows;
    for (let row = 0; row < tactical.heatmaps.rows; row += 1) {
      for (let column = 0; column < tactical.heatmaps.columns; column += 1) {
        const value =
          source.values[row * tactical.heatmaps.columns + column] /
          source.maximum;
        if (value < 0.02) continue;
        heatContext.fillStyle = heatColor(layer, Math.min(1, Math.sqrt(value)));
        heatContext.fillRect(
          FIELD_X + column * cellWidth,
          FIELD_Y + (tactical.heatmaps.rows - row - 1) * cellHeight,
          cellWidth + 1,
          cellHeight + 1,
        );
      }
    }
    context.filter = "blur(7px)";
    context.drawImage(heatLayerCanvas, 0, 0);
    context.filter = "none";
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
}

/** Ball + player dots, redrawn every playback frame — cheap (no blur, no
 * heatmap recompute), so it can run at full frame rate without cost. */
function drawPadLayer(
  canvas: HTMLCanvasElement,
  dataset: ReplayAnalysisDataset,
  currentTime: number,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);
  const pads = dataset.boostPads ?? [];
  for (const pad of pads) {
    const [x, y] = fieldPoint(pad.position.x, pad.position.z);
    const available = padAvailableAt(pad.events, currentTime);
    const radius = pad.isBig ? 10 : 5.4;
    context.beginPath();
    if (pad.isBig) context.arc(x, y, radius, 0, Math.PI * 2);
    else {
      context.moveTo(x, y - radius);
      context.lineTo(x + radius, y);
      context.lineTo(x, y + radius);
      context.lineTo(x - radius, y);
      context.closePath();
    }
    context.fillStyle = available
      ? pad.isBig ? "rgba(255,176,0,.98)" : "rgba(255,220,61,.96)"
      : "rgba(0,0,0,0)";
    context.fill();
    context.lineWidth = pad.isBig ? 2.4 : 1.2;
    context.strokeStyle = available
      ? "rgba(255,248,196,.95)"
      : "rgba(255,204,55,.32)";
    context.stroke();
  }
}

function focusIncludes(focus: MapFocus, id: string, team: number): boolean {
  return (
    focus === "all" ||
    (focus === "blue" && team === 0) ||
    (focus === "orange" && team === 1) ||
    focus === id
  );
}

function drawDynamicLayer(
  canvas: HTMLCanvasElement,
  dataset: ReplayAnalysisDataset,
  currentTime: number,
  paths: PathLayer,
  focus: MapFocus,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

  if (paths === "ball" || paths === "all") {
    drawRecentMotionPath(
      context, dataset.ball, dataset.ballStride, "#f5f7ed", 3.2,
      dataset, currentTime, 0.9,
    );
  }
  const teamIndices = [0, 0];
  for (const track of dataset.players) {
    const index = teamIndices[track.team === 1 ? 1 : 0]++;
    if (paths === "players" || paths === "all") {
      const selected = focusIncludes(focus, track.id, track.team);
      drawRecentMotionPath(
        context,
        track.samples,
        track.stride,
        playerColor(track.team, index),
        selected ? 3 : 1.7,
        dataset,
        currentTime,
        selected ? 1 : 0.16,
      );
    }
  }

  const ballBase = sampleBase(
    dataset.ball,
    dataset.ballStride,
    currentTime,
  );
  const [ballX, ballY] = fieldPoint(
    dataset.ball[ballBase + 1] || 0,
    dataset.ball[ballBase + 3] || 0,
  );
  teamIndices[0] = 0;
  teamIndices[1] = 0;
  for (const track of dataset.players) {
    const index = teamIndices[track.team === 1 ? 1 : 0]++;
    const selected = focusIncludes(focus, track.id, track.team);
    const base = sampleBase(track.samples, track.stride, currentTime);
    const [x, y] = fieldPoint(
      track.samples[base + 1] || 0,
      track.samples[base + 3] || 0,
    );
    context.beginPath();
    context.arc(x, y, selected ? 10 : 7, 0, Math.PI * 2);
    context.fillStyle = playerColor(track.team, index);
    context.globalAlpha = selected ? 1 : 0.25;
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = "#071014";
    context.stroke();
    context.fillStyle = "#dce8eb";
    context.font = '600 12px "Oxanium Variable", sans-serif';
    context.fillText(track.name.slice(0, 10), x + 14, y + 4);
    context.globalAlpha = 1;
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
  const staticCanvasRef = useRef<HTMLCanvasElement>(null);
  const padCanvasRef = useRef<HTMLCanvasElement>(null);
  const dynamicCanvasRef = useRef<HTMLCanvasElement>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [layer, setLayer] = useState<HeatmapLayer>("off");
  const [paths, setPaths] = useState<PathLayer>("players");
  const [focus, setFocus] = useState<MapFocus>("all");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(
    () => dataset.players[0]?.id ?? "",
  );
  const [drawing, setDrawing] = useState(false);
  const telestrator = useTelestrator(drawing);

  useEffect(() => {
    const canvas = staticCanvasRef.current;
    if (canvas) {
      drawStaticLayer(
        canvas,
        scratchCanvasRef,
        dataset,
        tactical,
        layer,
        layer === "player" ? selectedPlayerId : null,
      );
    }
  }, [dataset, layer, selectedPlayerId, tactical]);

  useEffect(() => {
    const padCanvas = padCanvasRef.current;
    if (padCanvas) drawPadLayer(padCanvas, dataset, currentTime);
    const canvas = dynamicCanvasRef.current;
    if (canvas) drawDynamicLayer(canvas, dataset, currentTime, paths, focus);
  }, [currentTime, dataset, focus, paths]);

  return (
    <div className="tactical-dashboard">
      <section className="tactical-map">
        <header>
          <span>LIVE POSITIONING</span>
          <strong>TACTICAL MAP</strong>
          <div className="tactical-map__head-actions">
            <button
              type="button"
              className="tactical-map__export"
              aria-label="Export tactical map as PNG"
              title="Export as PNG"
              onClick={() => {
                const staticCanvas = staticCanvasRef.current;
                const padCanvas = padCanvasRef.current;
                const dynamicCanvas = dynamicCanvasRef.current;
                if (!staticCanvas || !padCanvas || !dynamicCanvas) return;
                const composite = document.createElement("canvas");
                composite.width = MAP_WIDTH;
                composite.height = MAP_HEIGHT;
                const context = composite.getContext("2d")!;
                context.drawImage(staticCanvas, 0, 0);
                context.drawImage(padCanvas, 0, 0);
                context.drawImage(dynamicCanvas, 0, 0);
                const link = document.createElement("a");
                link.download = `tactical-map-${layer}${
                  layer === "player" && selectedPlayerId
                    ? `-${selectedPlayerId}`
                    : ""
                }.png`;
                link.href = composite.toDataURL("image/png");
                link.click();
              }}
            >
              ⬇ PNG
            </button>
            <button
              type="button"
              className={`tactical-map__draw-toggle${drawing ? " is-active" : ""}`}
              aria-pressed={drawing}
              aria-label={drawing ? "Stop drawing on the map" : "Draw on the map"}
              onClick={() => setDrawing((current) => !current)}
            >
              ✎ DRAW
            </button>
          </div>
        </header>
        <div className="tactical-map__canvas-wrap">
          <div className="tactical-map__canvas-frame">
            <canvas
              ref={staticCanvasRef}
              className="tactical-map__canvas"
              width={MAP_WIDTH}
              height={MAP_HEIGHT}
              aria-label="Synchronized 2D tactical map"
            />
            <canvas
              ref={padCanvasRef}
              className="tactical-map__dynamic-canvas"
              width={MAP_WIDTH}
              height={MAP_HEIGHT}
              aria-label="Boost pads layer"
            />
            <canvas
              ref={dynamicCanvasRef}
              className="tactical-map__dynamic-canvas"
              width={MAP_WIDTH}
              height={MAP_HEIGHT}
              aria-label="Recent routes and live positions layer"
            />
            <canvas
              ref={telestrator.canvasRef}
              className={`tactical-map__draw-canvas${drawing ? " is-active" : ""}`}
              aria-label="Drawing canvas over the tactical map"
              onPointerDown={telestrator.handlePointerDown}
              onPointerMove={telestrator.handlePointerMove}
              onPointerUp={telestrator.handlePointerUp}
              onPointerCancel={telestrator.handlePointerUp}
            />
          </div>
        </div>
        {drawing ? (
          <div className="tactical-map__draw-tools">
            <button
              type="button"
              disabled={!telestrator.strokes.length}
              onClick={telestrator.undo}
            >
              UNDO
            </button>
            <button
              type="button"
              disabled={!telestrator.strokes.length}
              onClick={telestrator.clear}
            >
              CLEAR
            </button>
          </div>
        ) : null}
        <div className="heatmap-switcher" aria-label="Heatmap layer">
          {(
            [
              ["off", "LIVE"],
              ["control", "CONTROL"],
              ["pressure", "PRESSURE"],
              ["ball", "HEATMAP"],
            ] as Array<[HeatmapLayer, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              className={
                layer === value ||
                (value === "control" &&
                  ["blue", "orange", "player"].includes(layer))
                  ? "is-active"
                  : ""
              }
              onClick={() => {
                if (value !== "control") {
                  setLayer(value);
                } else if (focus === "blue" || focus === "orange") {
                  setLayer(focus);
                } else if (focus !== "all") {
                  setSelectedPlayerId(focus);
                  setLayer("player");
                } else {
                  setLayer("control");
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="tactical-map__player-select">
          <span>FOCUS</span>
          <select
            aria-label="Map focus"
            value={focus}
            onChange={(event) => {
              const value = event.target.value;
              setFocus(value);
              if (!["all", "blue", "orange"].includes(value)) {
                setSelectedPlayerId(value);
                if (layer === "control") setLayer("player");
              } else if (layer === "player") {
                setLayer(value === "blue" ? "blue" : value === "orange" ? "orange" : "control");
              }
            }}
          >
            <option value="all">All players</option>
            <option value="blue">Blue team</option>
            <option value="orange">Orange team</option>
            {dataset.players.map((track) => (
              <option key={track.id} value={track.id}>{track.name}</option>
            ))}
          </select>
        </label>
        <div className="path-switcher" aria-label="Movement paths">
          <span>PATHS</span>
          {(
            [
              ["off", "OFF"],
              ["players", "PLAYERS"],
              ["ball", "BALL"],
              ["all", "ALL"],
            ] as Array<[PathLayer, string]>
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={paths === value ? "is-active" : ""}
              onClick={() => setPaths(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {layer === "player" ? (
          <select
            className="tactical-map__player-select"
            aria-label="Player heatmap"
            value={selectedPlayerId}
            onChange={(event) => setSelectedPlayerId(event.target.value)}
          >
            {dataset.players.map((track) => (
              <option key={track.id} value={track.id}>
                {track.name}
              </option>
            ))}
          </select>
        ) : null}
        {layer !== "off" ? (
          <div className={`heatmap-legend heatmap-legend--${layer}`}>
            <span>LOW</span>
            <i />
            <span>HIGH</span>
          </div>
        ) : null}
        {dataset.boostPads?.length ? (
          <div
            className="tactical-boost-legend"
            aria-label="Boost pad legend"
            data-boost-pad-count={dataset.boostPads.length}
          >
            <span>
              <i className="is-small" /> SMALL PAD
            </span>
            <span>
              <i className="is-big" /> FULL BOOST
            </span>
            <small>
              {dataset.boostPads.filter((pad) => !pad.isBig).length} SMALL ·{" "}
              {dataset.boostPads.filter((pad) => pad.isBig).length} LARGE ·{" "}
              {dataset.boostPads.length} / 34 PADS
            </small>
          </div>
        ) : null}
      </section>

      <section className="tactical-intelligence">
        <div className="possession-card">
          <span>CONFIRMED CLOSE CONTROL · ACTIVE PLAY</span>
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
          <small>
            NEUTRAL {tactical.possession.neutralPercent.toFixed(0)}% ·
            COVERAGE {tactical.possession.controlCoveragePercent.toFixed(0)}%
          </small>
        </div>
        <header className="detected-plays__head">
          <span>LOCAL DETECTION</span>
          <strong>REVIEW SIGNALS · {tactical.events.length}</strong>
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
                    {event.evidence === "review_candidate"
                      ? "REVIEW CANDIDATE"
                      : "DERIVED"}{" "}
                    · {Math.round(event.confidence * 100)}%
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
