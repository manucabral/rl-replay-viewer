import { memo } from "react";
import type { RenderQuality } from "../types";

interface QualitySelectorProps {
  value: RenderQuality;
  onChange: (quality: RenderQuality) => void;
}

export const QualitySelector = memo(function QualitySelector({
  value,
  onChange,
}: QualitySelectorProps) {
  return (
    <div className="quality-selector" role="group" aria-label="Render quality">
      <span className="quality-selector__label">RENDER</span>
      <button
        type="button"
        className={value === "auto" ? "is-active is-auto" : ""}
        aria-pressed={value === "auto"}
        onClick={() => onChange("auto")}
        title="Coordinates resolution, materials, stadium, shadows and culling"
      >
        Auto
        <small>30</small>
      </button>
      <button
        type="button"
        className={value === "extreme" ? "is-active is-extreme" : ""}
        aria-pressed={value === "extreme"}
        onClick={() => onChange("extreme")}
        title="30 FPS, simplified cars and minimum resolution"
      >
        Extreme
        <small>30</small>
      </button>
      <button
        type="button"
        className={value === "fluid" ? "is-active" : ""}
        aria-pressed={value === "fluid"}
        onClick={() => onChange("fluid")}
      >
        Fluid
        <small>30</small>
      </button>
      <button
        type="button"
        className={value === "max" ? "is-active" : ""}
        aria-pressed={value === "max"}
        onClick={() => onChange("max")}
        title="30 FPS, max DPR 1.0, adaptive shadows and stadium"
      >
        Max
        <small>30</small>
      </button>
    </div>
  );
});
