import { Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createAdaptiveEffectsPlugin,
  effectsPolicy,
} from "./adaptiveEffects";

describe("effectsPolicy", () => {
  it("progressively reduces distance and emission frequency", () => {
    expect(effectsPolicy("high").stride).toBe(1);
    expect(effectsPolicy("medium").distance).toBeGreaterThan(
      effectsPolicy("low").distance,
    );
    expect(effectsPolicy("extreme").stride).toBeGreaterThan(
      effectsPolicy("low").stride,
    );
  });

  it("throttles each effect stream independently and deactivates disabled trails", () => {
    const boost = vi.fn();
    const supersonic = vi.fn();
    const ball = vi.fn();
    const demo = vi.fn();
    const manager = {
      camera: { position: new Vector3() },
      updateBoostTrail: boost,
      updateSupersonicTrail: supersonic,
      updateBallTrail: ball,
      triggerDemoExplosion: demo,
    };
    const container = document.createElement("div");
    const plugin = createAdaptiveEffectsPlugin();
    plugin.setup?.({
      player: { effectsManager: manager },
      container,
    } as never);
    plugin.setLevel("low");

    manager.updateBoostTrail("car", true, new Vector3());
    manager.updateBallTrail(new Vector3());
    manager.updateBoostTrail("car", true, new Vector3());
    manager.updateBallTrail(new Vector3());
    expect(boost).toHaveBeenCalledTimes(1);
    expect(ball).toHaveBeenCalledTimes(1);

    plugin.setEnabled(false);
    manager.updateBoostTrail("car", true, new Vector3());
    expect(boost).toHaveBeenLastCalledWith("car", false, expect.any(Vector3));
  });
});
