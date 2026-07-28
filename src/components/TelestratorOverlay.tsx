import { memo } from "react";
import { useTelestrator } from "../hooks/useTelestrator";
import type { StrokeWeight } from "../lib/telestrator";

interface TelestratorOverlayProps {
  active: boolean;
}

const COLORS = ["#c6ff3f", "#26b9ff", "#ff7a1a", "#ffffff", "#ff465d"];
const WEIGHTS: Array<{ value: StrokeWeight; label: string }> = [
  { value: 0.6, label: "S" },
  { value: 1, label: "M" },
  { value: 1.8, label: "L" },
];

export const TelestratorOverlay = memo(function TelestratorOverlay({
  active,
}: TelestratorOverlayProps) {
  const {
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
  } = useTelestrator(active);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={`telestrator-canvas${active ? " is-active" : ""}${
          tool === "eraser" ? " is-erasing" : ""
        }`}
        aria-label="Drawing canvas over the replay"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
      {active ? (
        <div className="telestrator-toolbar">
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
              <button
                type="button"
                className={tool === "eraser" ? "is-active" : ""}
                aria-pressed={tool === "eraser"}
                aria-label="Eraser"
                onClick={() => setTool("eraser")}
              >
                ▧
              </button>
            </div>
            <div className="telestrator-toolbar__weights">
              {WEIGHTS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={weight === item.value ? "is-active" : ""}
                  aria-pressed={weight === item.value}
                  aria-label={`Stroke width ${item.label}`}
                  onClick={() => setWeight(item.value)}
                >
                  {item.label}
                </button>
              ))}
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
        </div>
      ) : null}
    </>
  );
});
