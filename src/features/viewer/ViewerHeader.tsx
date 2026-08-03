import { QualitySelector } from "../../components/QualitySelector";
import type { RenderQuality } from "../../types";

interface ViewerHeaderProps {
  quality: RenderQuality;
  onQualityChange: (quality: RenderQuality) => void;
}

export function ViewerHeader({ quality, onQualityChange }: ViewerHeaderProps) {
  return (
    <header className="top-bar">
      <QualitySelector value={quality} onChange={onQualityChange} />
      <div className="top-bar__actions">
        <div className="top-bar__shortcuts">
          <span><kbd>SPACE</kbd> Play</span>
          <span><kbd>TAB</kbd> Scoreboard</span>
          <span><kbd>B</kbd> Ball cam</span>
          <span><kbd>F</kbd> Fullscreen</span>
          <span><kbd>M</kbd> Breakpoint</span>
          <span><kbd>ESC</kbd> Panel</span>
        </div>
      </div>
    </header>
  );
}
