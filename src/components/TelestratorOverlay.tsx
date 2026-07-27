import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  renderTelestratorStrokes,
  type PencilStroke,
  type TelestratorStroke,
  type TelestratorTool,
} from "../lib/telestrator";

interface TelestratorOverlayProps {
  active: boolean;
  onToggle: () => void;
}

const COLORS = ["#c6ff3f", "#26b9ff", "#ff7a1a", "#ffffff", "#ff465d"];
const PENCIL_MIN_DISTANCE = 0.0025;

function pointerToNormalized(
  event: { clientX: number; clientY: number },
  canvas: HTMLCanvasElement,
) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
  };
}

export const TelestratorOverlay = memo(function TelestratorOverlay({
  active,
  onToggle,
}: TelestratorOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<TelestratorStroke[]>([]);
  const [tool, setTool] = useState<TelestratorTool>("pencil");
  const [color, setColor] = useState(COLORS[0]);
  const drawingRef = useRef<TelestratorStroke | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  // The ResizeObserver below is only ever (re)subscribed once, so its
  // callback closes over whatever `strokes` was at that first render —
  // committing a stroke later never refreshes that closure. Reading through
  // a ref instead means a resize (including the initial `resize()` call and
  // any spurious layout shift) always repaints what's actually on the
  // canvas right now instead of wiping it back to that first empty array.
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const redraw = useCallback((nextStrokes: TelestratorStroke[]) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    renderTelestratorStrokes(ctx, nextStrokes, canvas.width, canvas.height);
  }, []);

  useEffect(() => redraw(strokes), [redraw, strokes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const resize = () => {
      canvas.width = parent.clientWidth;
      canvas.height = parent.clientHeight;
      redraw(strokesRef.current);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [redraw]);

  const commitDrawing = useCallback(() => {
    const stroke = drawingRef.current;
    drawingRef.current = null;
    if (!stroke) return;
    setStrokes((current) => [...current, stroke]);
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (!active) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      event.preventDefault();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Some browsers can reject capture for a pointer that already
        // released (fast tap); drawing still works without it.
      }
      pointerIdRef.current = event.pointerId;
      const point = pointerToNormalized(event, canvas);
      const stroke: TelestratorStroke =
        tool === "pencil"
          ? { tool: "pencil", color, points: [point] }
          : { tool, color, start: point, end: point };
      drawingRef.current = stroke;
      redraw([...strokes, stroke]);
    },
    [active, color, redraw, strokes, tool],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (pointerIdRef.current !== event.pointerId) return;
      const canvas = canvasRef.current;
      const stroke = drawingRef.current;
      if (!canvas || !stroke) return;
      const point = pointerToNormalized(event, canvas);
      if (stroke.tool === "pencil") {
        const last = stroke.points[stroke.points.length - 1];
        const distance = Math.hypot(point.x - last.x, point.y - last.y);
        if (distance < PENCIL_MIN_DISTANCE) return;
        (stroke as PencilStroke).points.push(point);
      } else {
        stroke.end = point;
      }
      redraw([...strokes, stroke]);
    },
    [redraw, strokes],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (pointerIdRef.current !== event.pointerId) return;
      pointerIdRef.current = null;
      try {
        canvasRef.current?.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may never have been acquired; nothing to release.
      }
      commitDrawing();
    },
    [commitDrawing],
  );

  const undo = useCallback(() => {
    setStrokes((current) => current.slice(0, -1));
  }, []);

  const clear = useCallback(() => {
    setStrokes([]);
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={`telestrator-canvas${active ? " is-active" : ""}`}
        aria-label="Drawing canvas over the replay"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
      <div className="telestrator-toolbar">
        <button
          type="button"
          className={`telestrator-toolbar__toggle${active ? " is-active" : ""}`}
          aria-pressed={active}
          onClick={onToggle}
        >
          {active ? "DRAW: ON" : "DRAW"}
        </button>
        {active ? (
          <>
            <div className="telestrator-toolbar__tools">
              <button
                type="button"
                className={tool === "pencil" ? "is-active" : ""}
                aria-pressed={tool === "pencil"}
                aria-label="Freehand pencil"
                onClick={() => setTool("pencil")}
              >
                ✎
              </button>
              <button
                type="button"
                className={tool === "arrow" ? "is-active" : ""}
                aria-pressed={tool === "arrow"}
                aria-label="Arrow"
                onClick={() => setTool("arrow")}
              >
                ➜
              </button>
              <button
                type="button"
                className={tool === "circle" ? "is-active" : ""}
                aria-pressed={tool === "circle"}
                aria-label="Circle"
                onClick={() => setTool("circle")}
              >
                ◯
              </button>
            </div>
            <div className="telestrator-toolbar__colors">
              {COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={color === swatch ? "is-active" : ""}
                  style={{ backgroundColor: swatch }}
                  aria-label={`Color ${swatch}`}
                  aria-pressed={color === swatch}
                  onClick={() => setColor(swatch)}
                />
              ))}
            </div>
            <div className="telestrator-toolbar__actions">
              <button type="button" disabled={!strokes.length} onClick={undo}>
                UNDO
              </button>
              <button type="button" disabled={!strokes.length} onClick={clear}>
                CLEAR ALL
              </button>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
});
