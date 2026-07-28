import { Vector2 } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

// Objects that should glow (boost pads, boost trails) opt in by calling
// `mesh.layers.enable(BLOOM_LAYER)` in addition to their default layer 0, so
// they still render normally in the main pass too.
export const BLOOM_LAYER = 1;

export interface PostProcessingPlugin extends PlayerPlugin {
  setFxaaEnabled: (enabled: boolean) => void;
  setBloomEnabled: (enabled: boolean) => void;
}

const compositeShader = {
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null },
    bloomStrength: { value: 1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tBloom;
    uniform float bloomStrength;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec4 bloom = texture2D(tBloom, vUv);
      gl_FragColor = base + bloom * bloomStrength;
    }
  `,
};

/**
 * Cheap, standard-usage post-processing: FXAA edge smoothing (~free) plus an
 * optional selective bloom restricted to `BLOOM_LAYER` objects. A prior
 * attempt at scene-wide bloom washed out/blackened additive-blended elements
 * like the boost trail; rendering only the tagged layer into a separate
 * offscreen composer and additively compositing its texture back in avoids
 * that entirely.
 * Swaps in an EffectComposer by monkey-patching `renderer.render`, since the
 * vendor player's own render loop calls that directly and isn't pluggable.
 */
export function createPostProcessingPlugin(): PostProcessingPlugin {
  let composer: EffectComposer | null = null;
  let fxaaPass: FXAAPass | null = null;
  let compositePass: ShaderPass | null = null;
  let bloomComposer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let originalRender: ((...args: unknown[]) => void) | null = null;
  let fxaaEnabled = true;
  let bloomEnabled = false;
  // RenderPass itself calls `renderer.render(scene, camera)` as its base
  // draw — since that's the same renderer instance whose `.render` we patch
  // below, that inner call would recurse right back into `composer.render()`
  // without this guard (infinite recursion / stack overflow). The bloom
  // composer's own RenderPass hits the same patched function, so it shares
  // this guard too.
  let composing = false;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastPixelRatio = 0;

  const syncSize = (context: { renderer: PlayerPluginContext["renderer"] }) => {
    if (!composer || !fxaaPass || !bloomComposer) return;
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
    // Bloom only needs to contribute a soft glow, not crisp detail — half
    // resolution roughly quarters the cost of the extra scene render.
    bloomComposer.setPixelRatio(pixelRatio);
    bloomComposer.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  };

  const renderBloom = (context: PlayerRenderContext) => {
    if (!bloomComposer || !compositePass) return;
    const camera = context.camera;
    const previousLayersMask = camera.layers.mask;
    camera.layers.set(BLOOM_LAYER);
    bloomComposer.render();
    camera.layers.mask = previousLayersMask;
    compositePass.uniforms.tBloom.value =
      bloomComposer.renderTarget2.texture;
  };

  return {
    id: "post-processing",
    setup(context: PlayerPluginContext) {
      const instance = new EffectComposer(context.renderer);
      instance.addPass(new RenderPass(context.scene, context.camera));

      const fxaa = new FXAAPass();
      fxaa.enabled = fxaaEnabled;
      instance.addPass(fxaa);

      const bloomInstance = new EffectComposer(context.renderer);
      bloomInstance.renderToScreen = false;
      bloomInstance.addPass(new RenderPass(context.scene, context.camera));
      const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.8, 0.4, 0.85);
      bloomInstance.addPass(bloom);

      const composite = new ShaderPass(compositeShader);
      composite.uniforms.bloomStrength.value = bloomEnabled ? 1 : 0;
      instance.addPass(composite);
      instance.addPass(new OutputPass());

      composer = instance;
      fxaaPass = fxaa;
      compositePass = composite;
      bloomComposer = bloomInstance;
      bloomPass = bloom;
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
      if (bloomEnabled) {
        composing = true;
        try {
          renderBloom(context);
        } finally {
          composing = false;
        }
      } else if (compositePass) {
        compositePass.uniforms.tBloom.value = null;
      }
    },
    setFxaaEnabled(enabled) {
      fxaaEnabled = enabled;
      if (fxaaPass) fxaaPass.enabled = enabled;
    },
    setBloomEnabled(enabled) {
      bloomEnabled = enabled;
      if (compositePass) {
        compositePass.uniforms.bloomStrength.value = enabled ? 1 : 0;
      }
    },
    teardown(context: PlayerPluginContext) {
      if (originalRender) context.renderer.render = originalRender;
      originalRender = null;
      composer?.dispose();
      composer = null;
      fxaaPass = null;
      compositePass = null;
      bloomComposer?.dispose();
      bloomComposer = null;
      bloomPass = null;
    },
  };
}
