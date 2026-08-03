import { useCallback, useState } from "react";
import type { RenderQuality } from "../../types";

const QUALITY_STORAGE_KEY = "replay-cast-render-quality";

function initialRenderQuality(): RenderQuality {
  try {
    const stored = localStorage.getItem(QUALITY_STORAGE_KEY);
    return stored === "max" ||
      stored === "extreme" ||
      stored === "fluid" ||
      stored === "auto"
      ? stored
      : "auto";
  } catch {
    return "auto";
  }
}

export function useRenderQuality() {
  const [quality, setQuality] = useState<RenderQuality>(initialRenderQuality);
  const changeQuality = useCallback((next: RenderQuality) => {
    try {
      localStorage.setItem(QUALITY_STORAGE_KEY, next);
    } catch {
      // The preference remains active for this tab in private mode.
    }
    setQuality(next);
  }, []);
  return { quality, changeQuality };
}
