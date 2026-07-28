import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export interface PostProcessingPlugin extends PlayerPlugin {
  setFxaaEnabled: (enabled: boolean) => void;
}

/**
 * Cheap, standard-usage post-processing: FXAA edge smoothing only (~free).
 * A threshold bloom pass was tried here and dropped — it washed out/blackened
 * additive-blended elements like the boost trail, and wasn't wanted anyway.
 * Swaps in an EffectComposer by monkey-patching `renderer.render`, since the
 * vendor player's own render loop calls that directly and isn't pluggable.
 */
export function createPostProcessingPlugin(): PostProcessingPlugin {
  let composer: EffectComposer | null = null;
  let fxaaPass: FXAAPass | null = null;
  let originalRender: ((...args: unknown[]) => void) | null = null;
  let fxaaEnabled = true;
  // RenderPass itself calls `renderer.render(scene, camera)` as its base
  // draw — since that's the same renderer instance whose `.render` we patch
  // below, that inner call would recurse right back into `composer.render()`
  // without this guard (infinite recursion / stack overflow).
  let composing = false;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastPixelRatio = 0;

  const syncSize = (context: { renderer: PlayerPluginContext["renderer"] }) => {
    if (!composer || !fxaaPass) return;
    const canvas = context.renderer.domElement;
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    const pixelRatio = context.renderer.getPixelRatio();
    if (
      width === lastWidth &&
      height === lastHeight &&
      pixelRatio === lastPixelRatio
    ) {
      return;
    }
    lastWidth = width;
    lastHeight = height;
    lastPixelRatio = pixelRatio;
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    fxaaPass.material.uniforms["resolution"].value.set(
      1 / (width * pixelRatio),
      1 / (height * pixelRatio),
    );
  };

  return {
    id: "post-processing",
    setup(context: PlayerPluginContext) {
      const instance = new EffectComposer(context.renderer);
      instance.addPass(new RenderPass(context.scene, context.camera));
      instance.addPass(new OutputPass());

      const fxaa = new FXAAPass();
      fxaa.enabled = fxaaEnabled;
      instance.addPass(fxaa);

      composer = instance;
      fxaaPass = fxaa;
      lastWidth = 0;
      lastHeight = 0;
      lastPixelRatio = 0;
      syncSize(context);

      originalRender = context.renderer.render.bind(context.renderer) as (
        ...args: unknown[]
      ) => void;
      context.renderer.render = (...args: unknown[]) => {
        if (composing) {
          originalRender!(...args);
          return;
        }
        composing = true;
        try {
          composer!.render();
        } finally {
          composing = false;
        }
      };
    },
    beforeRender(context: PlayerRenderContext) {
      syncSize(context);
    },
    setFxaaEnabled(enabled) {
      fxaaEnabled = enabled;
      if (fxaaPass) fxaaPass.enabled = enabled;
    },
    teardown(context: PlayerPluginContext) {
      if (originalRender) context.renderer.render = originalRender;
      originalRender = null;
      composer?.dispose();
      composer = null;
      fxaaPass = null;
    },
  };
}
