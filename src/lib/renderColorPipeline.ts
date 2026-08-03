import {
  AgXToneMapping,
  Color,
  SRGBColorSpace,
  type Texture,
  type ToneMapping,
} from "three";
import type { PlayerPlugin, PlayerPluginContext } from "@rlrml/player";

/** Owns display conversion in one place so stadium and post effects agree. */
export function createRenderColorPipelinePlugin(): PlayerPlugin {
  let previousToneMapping: ToneMapping = AgXToneMapping;
  let previousExposure = 1;
  let previousOutputColorSpace: string = SRGBColorSpace;
  let previousBackground: Color | Texture | null = null;
  let installedBackground: Color | null = null;

  return {
    id: "render-color-pipeline",
    setup(context: PlayerPluginContext) {
      previousToneMapping = context.renderer.toneMapping;
      previousExposure = context.renderer.toneMappingExposure;
      previousOutputColorSpace = context.renderer.outputColorSpace;
      previousBackground = context.scene.background;

      context.renderer.outputColorSpace = SRGBColorSpace;
      context.renderer.toneMapping = AgXToneMapping;
      context.renderer.toneMappingExposure = 1.05;
      if (!context.scene.background) {
        installedBackground = new Color(0x08131f);
        context.scene.background = installedBackground;
      }
      context.container.dataset.colorPipeline = "srgb-agx";
      context.container.dataset.toneMappingExposure = "1.05";
    },
    teardown(context: PlayerPluginContext) {
      context.renderer.toneMapping = previousToneMapping;
      context.renderer.toneMappingExposure = previousExposure;
      context.renderer.outputColorSpace = previousOutputColorSpace;
      if (context.scene.background === installedBackground) {
        context.scene.background = previousBackground;
      }
      installedBackground = null;
      delete context.container.dataset.colorPipeline;
      delete context.container.dataset.toneMappingExposure;
    },
  };
}
