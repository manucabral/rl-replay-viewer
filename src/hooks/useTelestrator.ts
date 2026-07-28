import { useCallback, useEffect, useRef, useState } from "react";
import {
  renderTelestratorStrokes,
  strokeNearPoint,
  type PencilStroke,
  type StrokeWeight,
  type TelestratorStroke,
  type TelestratorTool,
} from "../lib/telestrator";

const PENCIL_MIN_DISTANCE = 0.0025;
const ERASER_RADIUS = 0.02;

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

/**
 * Shared drawing engine behind both the 3D viewport telestrator and the 2D
 * tactical map's draw mode: same tools, same stroke model, same canvas
 * resize handling — only the toolbar placement differs per caller.
 */
export function useTelestrator(active: boolean) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<TelestratorStroke[]>([]);
  const [tool, setTool] = useState<TelestratorTool>("pencil");
  const [color, setColor] = useState("#c6ff3f");
  const [weight, setWeight] = useState<StrokeWeight>(1);
  const drawingRef = useRef<TelestratorStroke | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const erasedRef = useRef(false);
  // See TelestratorOverlay history: the ResizeObserver below only ever
  // (re)subscribes once, so reading `strokes` directly in its closure would
  // repaint back to that first, stale (often empty) array on every resize.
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

  const eraseAt = useCallback((point: { x: number; y: number }) => {
    setStrokes((current) => {
      const next = current.filter(
        (stroke) => !strokeNearPoint(stroke, point, ERASER_RADIUS),
      );
      if (next.length !== current.length) erasedRef.current = true;
      return next;
    });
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
      if (tool === "eraser") {
        erasedRef.current = false;
        eraseAt(point);
        return;
      }
      const stroke: TelestratorStroke =
        tool === "pencil"
          ? { tool: "pencil", color, weight, points: [point] }
          : { tool, color, weight, start: point, end: point };
      drawingRef.current = stroke;
      redraw([...strokesRef.current, stroke]);
    },
    [active, color, eraseAt, redraw, tool, weight],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (pointerIdRef.current !== event.pointerId) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const point = pointerToNormalized(event, canvas);
      if (tool === "eraser") {
        eraseAt(point);
        return;
      }
      const stroke = drawingRef.current;
      if (!stroke) return;
      if (stroke.tool === "pencil") {
        const last = stroke.points[stroke.points.length - 1];
        const distance = Math.hypot(point.x - last.x, point.y - last.y);
        if (distance < PENCIL_MIN_DISTANCE) return;
        (stroke as PencilStroke).points.push(point);
      } else {
        stroke.end = point;
      }
      redraw([...strokesRef.current, stroke]);
    },
    [eraseAt, redraw, tool],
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
      if (tool === "eraser") {
        if (!erasedRef.current) redraw(strokesRef.current);
        return;
      }
      commitDrawing();
    },
    [commitDrawing, redraw, tool],
  );

  const undo = useCallback(() => {
    setStrokes((current) => current.slice(0, -1));
  }, []);

  const clear = useCallback(() => {
    setStrokes([]);
  }, []);

  return {
    canvasRef,
    strokes,
    tool,
    setTool,
    color,
    setColor,
    weight,
    setWeight,
    undo,
    clear,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  };
}
