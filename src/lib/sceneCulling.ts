import { Mesh } from "three";
import type { Object3D } from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export interface SceneCullingPlugin extends PlayerPlugin {
  getStats: () => { candidates: number; boundsComputed: number };
}

export function canPrepareCullingBounds(object: Object3D): object is Mesh {
  return object instanceof Mesh && object.frustumCulled;
}

/**
 * Computes missing bounds only for meshes Three/RLRML already marked as
 * cullable. Dynamic trails and arena glass deliberately use
 * `frustumCulled=false`; overriding that decision causes stale bounds and
 * disappearing geometry.
 */
export function createSceneCullingPlugin(): SceneCullingPlugin {
  let candidates = 0;
  let boundsComputed = 0;
  let resourceSignature = "";
  const processed = new WeakSet<Mesh>();

  const scan = (context: PlayerPluginContext | PlayerRenderContext) => {
    const nextSignature = [
      context.renderer.info.memory.geometries,
      context.scene.children.length,
    ].join(":");
    if (resourceSignature === nextSignature) return;
    resourceSignature = nextSignature;
    context.scene.traverse((object) => {
      if (
        !canPrepareCullingBounds(object) ||
        processed.has(object)
      ) {
        return;
      }
      processed.add(object);
      const geometry = object.geometry;
      if (!geometry.boundingSphere) {
        geometry.computeBoundingSphere();
        boundsComputed += 1;
      }
      candidates += 1;
    });
    context.container.dataset.renderCulling = "native-safe-bounds";
    context.container.dataset.renderCullCandidates = String(candidates);
  };

  return {
    id: "scene-culling",
    setup: scan,
    beforeRender: scan,
    getStats() {
      return { candidates, boundsComputed };
    },
    teardown(context) {
      resourceSignature = "";
      delete context.container.dataset.renderCulling;
      delete context.container.dataset.renderCullCandidates;
    },
  };
}
