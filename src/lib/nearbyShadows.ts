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
import type { LodLevel } from "./automaticLod";

export interface NearbyShadowsPlugin extends PlayerPlugin {
  setEnabled: (enabled: boolean) => void;
  setLevel: (level: LodLevel) => void;
  setGpuFrameTime: (gpuMs: number | null, targetFps: number) => void;
}

export type ShadowGpuTier = "normal" | "reduced" | "minimal";

export function shadowGpuTierForFrame(
  gpuMs: number | null,
  targetFps: number,
  previous: ShadowGpuTier = "normal",
): ShadowGpuTier {
  if (gpuMs === null || gpuMs <= 0) return previous;
  const pressure = gpuMs / (1000 / Math.max(1, targetFps));
  if (previous === "minimal") {
    return pressure <= 0.5 ? "reduced" : "minimal";
  }
  if (previous === "reduced") {
    if (pressure >= 0.85) return "minimal";
    return pressure <= 0.48 ? "normal" : "reduced";
  }
  if (pressure >= 0.9) return "minimal";
  if (pressure >= 0.65) return "reduced";
  return "normal";
}

export function shadowBudgetForLod(level: LodLevel) {
  return level === "high"
    ? { mapSize: 2048, distance: 3400, intervalMs: 140 }
    : level === "medium"
      ? { mapSize: 1024, distance: 2800, intervalMs: 240 }
      : { mapSize: 512, distance: 2100, intervalMs: 360 };
}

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
  let configuredLevel: LodLevel | null = null;
  let level: LodLevel = "high";
  let gpuTier: ShadowGpuTier = "normal";
  let lastUpdateAt = Number.NEGATIVE_INFINITY;
  const states = new WeakMap<Object3D, boolean>();

  const effectiveLevel = (): LodLevel => {
    if (gpuTier === "minimal") return "low";
    if (gpuTier === "reduced" && level === "high") return "medium";
    return level;
  };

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
      const budget = shadowBudgetForLod(effectiveLevel());
      if (object.shadow.mapSize.width !== budget.mapSize) {
        object.shadow.map?.dispose();
        object.shadow.map = null;
      }
      object.shadow.mapSize.set(budget.mapSize, budget.mapSize);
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
    configuredLevel = effectiveLevel();
  };

  const update = (context: PlayerRenderContext) => {
    if (!enabled) return;
    const shadowLevel = effectiveLevel();
    if (!configured || configuredLevel !== shadowLevel) configureScene(context);
    const now = performance.now();
    const budget = shadowBudgetForLod(shadowLevel);
    if (now - lastUpdateAt < budget.intervalMs) return;
    lastUpdateAt = now;
    const camera = context.camera.position;
    for (const car of context.cars) {
      const object = car.object3d;
      setObjectShadow(
        object,
        Boolean(object?.visible) &&
          object!.position.distanceTo(camera) <= budget.distance,
        states,
      );
    }
    const ball = context.ball.object3d;
    setObjectShadow(
      ball,
      Boolean(ball?.visible) &&
        ball!.position.distanceTo(camera) <= budget.distance,
      states,
    );
    context.renderer.shadowMap.needsUpdate = true;
    context.container.dataset.renderShadowGpuTier = gpuTier;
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
    setLevel(nextLevel) {
      level = nextLevel;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
    },
    setGpuFrameTime(gpuMs, targetFps) {
      const nextTier = shadowGpuTierForFrame(gpuMs, targetFps, gpuTier);
      if (nextTier === gpuTier) return;
      gpuTier = nextTier;
      configured = false;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
    },
    teardown(context) {
      context.renderer.shadowMap.autoUpdate = true;
      for (const object of context.scene.children) {
        if (object instanceof DirectionalLight) object.castShadow = false;
      }
      configured = false;
      configuredLevel = null;
      gpuTier = "normal";
      delete context.container.dataset.renderShadowGpuTier;
    },
  };
}
