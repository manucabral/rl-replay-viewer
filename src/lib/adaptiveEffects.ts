import type {
  PlayerPlugin,
  PlayerPluginContext,
} from "@rlrml/player";
import type { Vector3 } from "three";
import type { LodLevel } from "./automaticLod";

type EffectMethod = (...args: any[]) => any;
type EffectManager = {
  camera?: { position: Vector3 };
  updateBoostTrail: EffectMethod;
  updateSupersonicTrail: EffectMethod;
  updateBallTrail: EffectMethod;
  triggerDemoExplosion: EffectMethod;
};
type EffectMethodName = Exclude<keyof EffectManager, "camera">;
type EffectKind = "boost" | "supersonic" | "ball" | "demo";

export interface AdaptiveEffectsPlugin extends PlayerPlugin {
  setLevel: (level: LodLevel) => void;
  setEnabled: (enabled: boolean) => void;
  getStats: () => { emitted: number; skipped: number };
}

export function effectsPolicy(level: LodLevel) {
  return level === "high"
    ? { distance: Number.POSITIVE_INFINITY, stride: 1 }
    : level === "medium"
      ? { distance: 6500, stride: 1 }
      : level === "low"
        ? { distance: 4400, stride: 2 }
        : { distance: 2600, stride: 3 };
}

/** Scales the original RLRML effects without adding a parallel particle system. */
export function createAdaptiveEffectsPlugin(): AdaptiveEffectsPlugin {
  let level: LodLevel = "high";
  let enabled = true;
  let emitted = 0;
  let skipped = 0;
  const sequences: Record<EffectKind, number> = {
    boost: 0,
    supersonic: 0,
    ball: 0,
    demo: 0,
  };
  let manager: EffectManager | null = null;
  let container: HTMLElement | null = null;
  const originals = new Map<EffectMethodName, EffectMethod>();

  const emissionDecision = (
    kind: EffectKind,
    position?: Vector3,
  ): "emit" | "skip" | "deactivate" => {
    if (!enabled) return "deactivate";
    const policy = effectsPolicy(level);
    if (
      position &&
      manager?.camera &&
      manager.camera.position.distanceTo(position) > policy.distance
    ) {
      return "deactivate";
    }
    sequences[kind] += 1;
    return sequences[kind] % policy.stride === 0 ? "emit" : "skip";
  };

  const record = (allowed: boolean) => {
    if (allowed) emitted += 1;
    else skipped += 1;
    return allowed;
  };

  return {
    id: "adaptive-effects",
    setup(context: PlayerPluginContext) {
      manager = context.player.effectsManager as EffectManager;
      container = context.container;
      const boost = manager.updateBoostTrail.bind(manager);
      const supersonic = manager.updateSupersonicTrail.bind(manager);
      const ball = manager.updateBallTrail.bind(manager);
      const demo = manager.triggerDemoExplosion.bind(manager);
      originals.set("updateBoostTrail", boost);
      originals.set("updateSupersonicTrail", supersonic);
      originals.set("updateBallTrail", ball);
      originals.set("triggerDemoExplosion", demo);

      manager.updateBoostTrail = (id, active, position, ...rest) => {
        if (!active) return boost(id, false, position, ...rest);
        const decision = emissionDecision("boost", position);
        record(decision === "emit");
        if (decision === "deactivate") return boost(id, false, position, ...rest);
        if (decision === "emit") return boost(id, active, position, ...rest);
      };
      manager.updateSupersonicTrail = (id, active, position, ...rest) => {
        if (!active) return supersonic(id, false, position, ...rest);
        const decision = emissionDecision("supersonic", position);
        record(decision === "emit");
        if (decision === "deactivate") {
          return supersonic(id, false, position, ...rest);
        }
        if (decision === "emit") {
          return supersonic(id, active, position, ...rest);
        }
      };
      manager.updateBallTrail = (position, ...rest) => {
        const decision = emissionDecision("ball", position);
        record(decision === "emit");
        if (decision === "emit") return ball(position, ...rest);
      };
      manager.triggerDemoExplosion = (position, ...rest) => {
        const decision =
          level === "extreme"
            ? "deactivate"
            : emissionDecision("demo", position);
        record(decision === "emit");
        if (decision === "emit") {
          return demo(position, ...rest);
        }
      };
      context.container.dataset.renderParticles = level;
    },
    setLevel(nextLevel) {
      level = nextLevel;
      if (container) container.dataset.renderParticles = level;
    },
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
    },
    getStats() {
      return { emitted, skipped };
    },
    teardown(context) {
      if (manager) {
        for (const [key, original] of originals) manager[key] = original;
      }
      originals.clear();
      for (const kind of Object.keys(sequences) as EffectKind[]) {
        sequences[kind] = 0;
      }
      manager = null;
      container = null;
      delete context.container.dataset.renderParticles;
    },
  };
}
