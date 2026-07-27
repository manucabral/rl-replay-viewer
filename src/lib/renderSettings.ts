import type { AdvancedRenderSettings } from "../types";

export const ADVANCED_RENDER_STORAGE_KEY =
  "replay-cast-advanced-render-settings-v1";

export const DEFAULT_ADVANCED_RENDER_SETTINGS: AdvancedRenderSettings = {
  dprCap: 1,
  shadows: "auto",
  materials: "auto",
  stadium: "auto",
  nameTags: true,
  boostTrails: true,
  highFrameRate: true,
};

export function readAdvancedRenderSettings(): AdvancedRenderSettings {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(ADVANCED_RENDER_STORAGE_KEY) ?? "null",
    ) as Partial<AdvancedRenderSettings> | null;
    if (!parsed) return DEFAULT_ADVANCED_RENDER_SETTINGS;
    return {
      dprCap:
        typeof parsed.dprCap === "number"
          ? Math.max(0.35, Math.min(1, parsed.dprCap))
          : 1,
      shadows: ["auto", "on", "off"].includes(parsed.shadows ?? "")
        ? parsed.shadows!
        : "auto",
      materials: ["auto", "high", "medium", "low", "extreme"].includes(
        parsed.materials ?? "",
      )
        ? parsed.materials!
        : "auto",
      stadium: ["auto", "full", "reduced", "minimal"].includes(
        parsed.stadium ?? "",
      )
        ? parsed.stadium!
        : "auto",
      nameTags: parsed.nameTags ?? true,
      boostTrails: parsed.boostTrails ?? true,
      highFrameRate: parsed.highFrameRate ?? true,
    };
  } catch {
    return DEFAULT_ADVANCED_RENDER_SETTINGS;
  }
}
