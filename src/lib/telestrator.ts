export type TelestratorTool = "pencil" | "arrow" | "circle" | "eraser";

/** Normalized to [0, 1] of the canvas size, so strokes stay correct across resizes. */
export interface StrokePoint {
  x: number;
  y: number;
}

/** Multiplier on the base line width: thin/medium/thick. */
export type StrokeWeight = 0.6 | 1 | 1.8;

export interface PencilStroke {
  tool: "pencil";
  color: string;
  weight: StrokeWeight;
  points: StrokePoint[];
}

export interface ArrowStroke {
  tool: "arrow";
  color: string;
  weight: StrokeWeight;
  start: StrokePoint;
  end: StrokePoint;
}

export interface CircleStroke {
  tool: "circle";
  color: string;
  weight: StrokeWeight;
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

function distanceToSegment(
  point: StrokePoint,
  start: StrokePoint,
  end: StrokePoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSq,
    ),
  );
  const projX = start.x + t * dx;
  const projY = start.y + t * dy;
  return Math.hypot(point.x - projX, point.y - projY);
}

/**
 * Normalized-space hit test used by the eraser tool. Approximate for circles
 * (distance to the ellipse's boundary, not the exact curve) — good enough for
 * "is the eraser roughly over this shape".
 */
export function strokeNearPoint(
  stroke: TelestratorStroke,
  point: StrokePoint,
  threshold: number,
): boolean {
  if (stroke.tool === "pencil") {
    for (let index = 1; index < stroke.points.length; index += 1) {
      if (
        distanceToSegment(point, stroke.points[index - 1], stroke.points[index]) <=
        threshold
      ) {
        return true;
      }
    }
    return stroke.points.length === 1
      ? Math.hypot(point.x - stroke.points[0].x, point.y - stroke.points[0].y) <=
          threshold
      : false;
  }
  if (stroke.tool === "arrow") {
    return distanceToSegment(point, stroke.start, stroke.end) <= threshold;
  }
  const centerX = (stroke.start.x + stroke.end.x) / 2;
  const centerY = (stroke.start.y + stroke.end.y) / 2;
  const radiusX = Math.max(0.001, Math.abs(stroke.end.x - stroke.start.x) / 2);
  const radiusY = Math.max(0.001, Math.abs(stroke.end.y - stroke.start.y) / 2);
  const normalizedRadius = Math.hypot(
    (point.x - centerX) / radiusX,
    (point.y - centerY) / radiusY,
  );
  return Math.abs(normalizedRadius - 1) * Math.min(radiusX, radiusY) <= threshold;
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
  const baseLineWidth = Math.max(2, Math.min(width, height) * 0.006);

  for (const stroke of strokes) {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = baseLineWidth * (stroke.weight ?? 1);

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
