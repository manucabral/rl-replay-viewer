import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import type { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import { invalidateReplayRender } from "./renderInvalidation";

export type AntialiasingMode = "none" | "fxaa" | "smaa";

export interface PostProcessingPlugin extends PlayerPlugin {
  setAntialiasing: (mode: AntialiasingMode) => void;
  getGpuResourceStats: () => { renderTargets: number };
}

/** One scene render plus the antialiasing pass selected for the device. */
export function createPostProcessingPlugin(): PostProcessingPlugin {
  let composer: EffectComposer | null = null;
  let fxaaPass: FXAAPass | null = null;
  let smaaPass: SMAAPass | null = null;
  let smaaLoading: Promise<void> | null = null;
  let originalRender: ((...args: unknown[]) => void) | null = null;
  let mode: AntialiasingMode = "fxaa";
  let composing = false;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastPixelRatio = 0;
  let container: HTMLElement | null = null;

  const applyMode = () => {
    if (fxaaPass) {
      fxaaPass.enabled = mode === "fxaa" || (mode === "smaa" && !smaaPass);
    }
    if (smaaPass) smaaPass.enabled = mode === "smaa";
    if (container) {
      container.dataset.renderAntialiasing =
        mode === "smaa" && !smaaPass ? "fxaa-loading-smaa" : mode;
    }
  };

  const ensureSmaa = () => {
    if (smaaPass || smaaLoading) return;
    smaaLoading = import("three/addons/postprocessing/SMAAPass.js")
      .then(({ SMAAPass: Pass }) => {
        if (!composer) return;
        smaaPass = new Pass();
        composer.insertPass(smaaPass, 2);
        composer.setSize(lastWidth || 1, lastHeight || 1);
        applyMode();
        invalidateReplayRender(container!);
      })
      .finally(() => {
        smaaLoading = null;
      });
  };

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
      const fxaa = new FXAAPass();
      instance.addPass(fxaa);
      instance.addPass(new OutputPass());

      composer = instance;
      fxaaPass = fxaa;
      container = context.container;
      applyMode();
      syncSize(context);

      originalRender = context.renderer.render.bind(context.renderer) as (
        ...args: unknown[]
      ) => void;
      context.renderer.render = (...args: unknown[]) => {
        if (composing || mode === "none") {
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
    setAntialiasing(nextMode) {
      mode = nextMode;
      if (mode === "smaa") ensureSmaa();
      applyMode();
    },
    getGpuResourceStats() {
      return { renderTargets: composer ? 2 + (smaaPass ? 2 : 0) : 0 };
    },
    teardown(context: PlayerPluginContext) {
      if (originalRender) context.renderer.render = originalRender;
      originalRender = null;
      composer?.dispose();
      composer = null;
      fxaaPass = null;
      smaaPass = null;
      smaaLoading = null;
      container = null;
      delete context.container.dataset.renderAntialiasing;
    },
  };
}
