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
    <label className="quality-selector">
      <span className="quality-selector__label">QUALITY</span>
      <span className="quality-selector__control">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value as RenderQuality)}
          aria-label="Render quality"
        >
          <option value="auto">Auto · Recommended</option>
          <option value="extreme">Performance · Lowest quality</option>
          <option value="fluid">Balanced · HD</option>
          <option value="max">Best quality · 1080p</option>
        </select>
        <i aria-hidden="true" />
      </span>
    </label>
  );
});
