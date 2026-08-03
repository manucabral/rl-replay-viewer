import type { PlayerPluginDefinition, ReplayPlayer } from "@rlrml/player";
import { createAdaptivePlayerOverlayPlugin } from "./adaptivePlayerOverlay";
import { createAdaptiveEffectsPlugin } from "./adaptiveEffects";
import { createAnalysisOverlayPlugin } from "./analysisOverlay";
import { createAutomaticLodPlugin } from "./automaticLod";
import { createBakedLightingPlugin } from "./bakedLighting";
import { createBallAndGrassPbrPlugin } from "./ballAndGrassPbr";
import type { ReplayAnalysisDataset } from "./binaryMotion";
import { createCarPbrMaterialsPlugin } from "./carPbrMaterials";
import { createContactShadowsPlugin } from "./contactShadows";
import { createHdriIblPlugin } from "./hdriIbl";
import { createMaterialLodPlugin } from "./materialLod";
import { createNearbyShadowsPlugin } from "./nearbyShadows";
import { createPostProcessingPlugin } from "./postProcessing";
import { createRenderColorPipelinePlugin } from "./renderColorPipeline";
import { createSceneCullingPlugin } from "./sceneCulling";
import { createRocketLeagueFieldPlugin } from "./rocketLeagueField";
import { createStadiumAppearancePlugin } from "./stadiumAppearance";
import { createStadiumLodPlugin } from "./stadiumLod";
import { createTextureCompressionPlugin } from "./textureCompression";
import { createTextureFilteringPlugin } from "./textureFiltering";

function idleSlot(): Promise<void> {
  return new Promise((resolve) => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => resolve(), { timeout: 500 });
    } else {
      globalThis.setTimeout(resolve, 0);
    }
  });
}

async function waitForPausedIdle(
  player: ReplayPlayer,
  shouldContinue: () => boolean,
): Promise<boolean> {
  while (shouldContinue()) {
    while (shouldContinue() && player.getSnapshot()?.playing) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 200));
    }
    if (!shouldContinue()) return false;
    await idleSlot();
    if (!player.getSnapshot()?.playing) return shouldContinue();
  }
  return false;
}

export async function installReplayVisualPlugins(
  player: ReplayPlayer,
  analysis: ReplayAnalysisDataset,
  shouldContinue: () => boolean = () => true,
): Promise<void> {
  if (player.getPlugins().some((plugin) => plugin.id === "analysis-overlay")) {
    return;
  }
  const corePlugins: PlayerPluginDefinition[] = [
    createTextureCompressionPlugin(),
    createRenderColorPipelinePlugin(),
    createTextureFilteringPlugin(),
    createAdaptivePlayerOverlayPlugin(),
    createAutomaticLodPlugin(),
    createAdaptiveEffectsPlugin(),
    createSceneCullingPlugin(),
    createAnalysisOverlayPlugin(analysis),
  ];
  for (const plugin of corePlugins) {
    if (!shouldContinue()) return;
    player.addPlugin(plugin);
  }

  // Expensive appearance plugins are not required for the first interactive
  // frame. Add them one at a time only while playback is paused so shader and
  // geometry setup cannot steal a live replay frame.
  const visualPlugins: PlayerPluginDefinition[] = [
    createRocketLeagueFieldPlugin(),
    createStadiumLodPlugin(),
    createStadiumAppearancePlugin(),
    createBakedLightingPlugin(),
    createHdriIblPlugin(),
    createCarPbrMaterialsPlugin(),
    createBallAndGrassPbrPlugin(),
    createMaterialLodPlugin(),
    createContactShadowsPlugin(),
    createNearbyShadowsPlugin(),
    createPostProcessingPlugin(),
  ];
  for (const plugin of visualPlugins) {
    if (!(await waitForPausedIdle(player, shouldContinue))) return;
    player.addPlugin(plugin);
  }
}
