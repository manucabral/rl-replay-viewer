import { memo } from "react";

interface SparklineProps {
  values: number[];
  max: number;
  color: string;
  width?: number;
  height?: number;
}

/** Lightweight inline SVG trend line — avoids a canvas + ref just to draw a
 * few dozen points per stats row. */
export const Sparkline = memo(function Sparkline({
  values,
  max,
  color,
  width = 64,
  height = 18,
}: SparklineProps) {
  if (!values.length || max <= 0) return null;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const points = values
    .map((value, index) => {
      const x = index * step;
      const y = height - (Math.max(0, Math.min(max, value)) / max) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      className="sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <polyline points={points} fill="none" stroke={color} strokeWidth={1.4} />
    </svg>
  );
});
