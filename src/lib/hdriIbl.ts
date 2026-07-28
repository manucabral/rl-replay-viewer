import { PMREMGenerator, type Mesh, type Scene, type Texture } from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export interface HdriIblPlugin extends PlayerPlugin {
  setEnabled: (enabled: boolean) => void;
}

/**
 * Bakes the currently-loaded stadium into an image-based-lighting environment
 * map — ambient reflections on car paint, ball and glass that a spherical
 * harmonics probe (`bakedLighting.ts`) can't provide — without introducing a
 * visible skybox. Only `scene.environment` is touched; `scene.background`
 * stays owned by `stadiumAppearance.ts`, so any gap in the arena shell still
 * reads as the existing flat color rather than a real (and easy-to-clip-into)
 * sky, which is why `stadiumLod.ts` deliberately never culls the roof.
 *
 * The bake is a handful of offscreen renders done once, not per frame, the
 * same "compute once, zero per-frame draw calls" trade the SH probe makes.
 */
export function createHdriIblPlugin(): HdriIblPlugin {
  let pmrem: PMREMGenerator | null = null;
  let bakedTexture: Texture | null = null;
  let previousEnvironment: Texture | null = null;
  let sceneRef: Scene | null = null;
  let enabled = true;
  let bakedForMeshCount = -1;

  const bake = (context: PlayerPluginContext | PlayerRenderContext) => {
    if (!pmrem) return;
    const previousBake = bakedTexture;
    const rendered = pmrem.fromScene(context.scene, 0, 1, 20000);
    bakedTexture = rendered.texture;
    context.scene.environment = bakedTexture;
    previousBake?.dispose();
    if (context.container) {
      context.container.dataset.hdriIbl = "scene-baked";
    }
  };

  return {
    id: "hdri-ibl",
    setup(context: PlayerPluginContext) {
      sceneRef = context.scene;
      previousEnvironment = context.scene.environment;
      pmrem = new PMREMGenerator(context.renderer);
      bakedForMeshCount = -1;
    },
    beforeRender(context: PlayerRenderContext) {
      if (!enabled || !pmrem) return;
      const meshCount = (context.player.arenaManager.arenaMeshes as Mesh[])
        .length;
      if (meshCount === 0 || meshCount === bakedForMeshCount) return;
      bakedForMeshCount = meshCount;
      bake(context);
    },
    setEnabled(nextEnabled) {
      if (enabled === nextEnabled) return;
      enabled = nextEnabled;
      if (!enabled) {
        if (sceneRef && sceneRef.environment === bakedTexture) {
          sceneRef.environment = previousEnvironment;
        }
        bakedTexture?.dispose();
        bakedTexture = null;
        bakedForMeshCount = -1;
      }
    },
    teardown(context: PlayerPluginContext) {
      if (context.scene.environment === bakedTexture) {
        context.scene.environment = previousEnvironment;
      }
      bakedTexture?.dispose();
      bakedTexture = null;
      pmrem?.dispose();
      pmrem = null;
      previousEnvironment = null;
      sceneRef = null;
      bakedForMeshCount = -1;
      if (context.container) {
        delete context.container.dataset.hdriIbl;
      }
    },
  };
}
