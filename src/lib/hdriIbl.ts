import {
  PMREMGenerator,
  type Scene,
  type Texture,
  type WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { PlayerPlugin, PlayerPluginContext } from "@rlrml/player";

export interface HdriIblPlugin extends PlayerPlugin {
  setEnabled: (enabled: boolean) => void;
  getGpuResourceStats: () => { renderTargets: number };
}

/**
 * Builds one small neutral PMREM while paused. It supplies specular reflections
 * to PBR paint, glass and the ball without a skybox or per-frame scene render.
 */
export function createHdriIblPlugin(): HdriIblPlugin {
  let target: WebGLRenderTarget | null = null;
  let environment: Texture | null = null;
  let previousEnvironment: Texture | null = null;
  let scene: Scene | null = null;
  let enabled = true;

  const apply = () => {
    if (!scene) return;
    scene.environment = enabled ? environment : previousEnvironment;
  };

  return {
    id: "hdri-ibl",
    setup(context: PlayerPluginContext) {
      scene = context.scene;
      previousEnvironment = context.scene.environment;
      const pmrem = new PMREMGenerator(context.renderer);
      const room = new RoomEnvironment();
      pmrem.compileCubemapShader();
      target = pmrem.fromScene(room, 0.04, 1, 100);
      environment = target.texture;
      room.dispose();
      pmrem.dispose();
      apply();
      context.container.dataset.ambientReflections = "pmrem-neutral";
    },
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      apply();
    },
    getGpuResourceStats() {
      return { renderTargets: target ? 1 : 0 };
    },
    teardown(context: PlayerPluginContext) {
      if (context.scene.environment === environment) {
        context.scene.environment = previousEnvironment;
      }
      target?.dispose();
      target = null;
      environment = null;
      previousEnvironment = null;
      scene = null;
      delete context.container.dataset.ambientReflections;
    },
  };
}
