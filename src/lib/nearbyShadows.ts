import {
  DirectionalLight,
  Mesh,
  PCFSoftShadowMap,
  type Object3D,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export interface NearbyShadowsPlugin extends PlayerPlugin {
  setEnabled: (enabled: boolean) => void;
}

const SHADOW_DISTANCE = 3000;
const UPDATE_INTERVAL_MS = 220;

function setObjectShadow(
  object: Object3D | null,
  enabled: boolean,
  states: WeakMap<Object3D, boolean>,
) {
  if (!object || states.get(object) === enabled) return;
  states.set(object, enabled);
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = enabled;
      child.receiveShadow = enabled;
    }
  });
}

/**
 * Keeps the arena as a receiver and limits shadow casters to nearby actors.
 * The expensive scene traversal is throttled and never enters React state.
 */
export function createNearbyShadowsPlugin(): NearbyShadowsPlugin {
  let enabled = false;
  let configured = false;
  let lastUpdateAt = Number.NEGATIVE_INFINITY;
  const states = new WeakMap<Object3D, boolean>();

  const configureScene = (context: PlayerPluginContext) => {
    // This shadow map only ever runs when the user explicitly forces
    // "Sombras: Activadas" in Advanced (see playerPerformance.ts) — it's
    // already an opt-in, accepted-cost path, so it can afford the softer,
    // higher-resolution map (still a one-shot cost: autoUpdate stays off,
    // it only re-renders when something actually needs a shadow refresh).
    context.renderer.shadowMap.type = PCFSoftShadowMap;
    context.renderer.shadowMap.autoUpdate = false;
    for (const object of context.scene.children) {
      if (!(object instanceof DirectionalLight)) continue;
      object.castShadow = true;
      object.shadow.mapSize.set(2048, 2048);
      object.shadow.camera.left = -5200;
      object.shadow.camera.right = 5200;
      object.shadow.camera.top = 6200;
      object.shadow.camera.bottom = -6200;
      object.shadow.camera.near = 100;
      object.shadow.camera.far = 20_000;
      object.shadow.bias = -0.00015;
      object.shadow.normalBias = 0.02;
      object.shadow.camera.updateProjectionMatrix();
    }
    const arenaMeshes = context.player.arenaManager.arenaMeshes as Mesh[];
    for (const mesh of arenaMeshes) {
      mesh.castShadow = false;
      mesh.receiveShadow = true;
    }
    configured = true;
  };

  const update = (context: PlayerRenderContext) => {
    if (!enabled) return;
    if (!configured) configureScene(context);
    const now = performance.now();
    if (now - lastUpdateAt < UPDATE_INTERVAL_MS) return;
    lastUpdateAt = now;
    const camera = context.camera.position;
    for (const car of context.cars) {
      const object = car.object3d;
      setObjectShadow(
        object,
        Boolean(object?.visible) &&
          object!.position.distanceTo(camera) <= SHADOW_DISTANCE,
        states,
      );
    }
    const ball = context.ball.object3d;
    setObjectShadow(
      ball,
      Boolean(ball?.visible) &&
        ball!.position.distanceTo(camera) <= SHADOW_DISTANCE,
      states,
    );
    context.renderer.shadowMap.needsUpdate = true;
  };

  return {
    id: "nearby-shadows",
    setup() {
      configured = false;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
    },
    beforeRender: update,
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
    },
    teardown(context) {
      context.renderer.shadowMap.autoUpdate = true;
      for (const object of context.scene.children) {
        if (object instanceof DirectionalLight) object.castShadow = false;
      }
      configured = false;
    },
  };
}
