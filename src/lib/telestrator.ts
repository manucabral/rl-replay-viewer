export type TelestratorTool = "pencil" | "arrow" | "circle";

/** Normalized to [0, 1] of the canvas size, so strokes stay correct across resizes. */
export interface StrokePoint {
  x: number;
  y: number;
}

export interface PencilStroke {
  tool: "pencil";
  color: string;
  points: StrokePoint[];
}

export interface ArrowStroke {
  tool: "arrow";
  color: string;
  start: StrokePoint;
  end: StrokePoint;
}

export interface CircleStroke {
  tool: "circle";
  color: string;
  /** Opposite corners of the ellipse's bounding box, drag-to-draw style. */
  start: StrokePoint;
  end: StrokePoint;
}

export type TelestratorStroke = PencilStroke | ArrowStroke | CircleStroke;

const ARROWHEAD_LENGTH = 0.03;
const ARROWHEAD_ANGLE = Math.PI / 7;

/**
 * The two points that close off an arrowhead at `end`, pointing back along
 * the shaft. Kept pure (no canvas API) so it can be unit tested directly.
 */
export function arrowHeadPoints(
  start: StrokePoint,
  end: StrokePoint,
): [StrokePoint, StrokePoint] {
  const shaftAngle = Math.atan2(end.y - start.y, end.x - start.x);
  const leftAngle = shaftAngle + Math.PI - ARROWHEAD_ANGLE;
  const rightAngle = shaftAngle + Math.PI + ARROWHEAD_ANGLE;
  return [
    {
      x: end.x + ARROWHEAD_LENGTH * Math.cos(leftAngle),
      y: end.y + ARROWHEAD_LENGTH * Math.sin(leftAngle),
    },
    {
      x: end.x + ARROWHEAD_LENGTH * Math.cos(rightAngle),
      y: end.y + ARROWHEAD_LENGTH * Math.sin(rightAngle),
    },
  ];
}

function toPixels(point: StrokePoint, width: number, height: number) {
  return { x: point.x * width, y: point.y * height };
}

/** Clears the canvas and redraws every stroke from scratch (no per-frame cost — only called on change). */
export function renderTelestratorStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: TelestratorStroke[],
  width: number,
  height: number,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const lineWidth = Math.max(2, Math.min(width, height) * 0.006);

  for (const stroke of strokes) {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = lineWidth;

    if (stroke.tool === "pencil") {
      if (stroke.points.length < 2) continue;
      ctx.beginPath();
      const first = toPixels(stroke.points[0], width, height);
      ctx.moveTo(first.x, first.y);
      for (let index = 1; index < stroke.points.length; index += 1) {
        const point = toPixels(stroke.points[index], width, height);
        ctx.lineTo(point.x, point.y);
      }
      ctx.stroke();
      continue;
    }

    if (stroke.tool === "arrow") {
      const start = toPixels(stroke.start, width, height);
      const end = toPixels(stroke.end, width, height);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      const [left, right] = arrowHeadPoints(stroke.start, stroke.end);
      const leftPx = toPixels(left, width, height);
      const rightPx = toPixels(right, width, height);
      ctx.beginPath();
      ctx.moveTo(leftPx.x, leftPx.y);
      ctx.lineTo(end.x, end.y);
      ctx.lineTo(rightPx.x, rightPx.y);
      ctx.stroke();
      continue;
    }

    // circle/ellipse: start/end are opposite corners of the bounding box.
    const start = toPixels(stroke.start, width, height);
    const end = toPixels(stroke.end, width, height);
    const centerX = (start.x + end.x) / 2;
    const centerY = (start.y + end.y) / 2;
    const radiusX = Math.abs(end.x - start.x) / 2;
    const radiusY = Math.abs(end.y - start.y) / 2;
    if (radiusX < 0.5 || radiusY < 0.5) continue;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}
