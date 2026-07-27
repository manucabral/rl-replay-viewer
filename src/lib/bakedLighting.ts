import {
  Color,
  LightProbe,
  SphericalHarmonics3,
  Vector3,
} from "three";
import type { PlayerPlugin, PlayerPluginContext } from "@rlrml/player";

function bakedStadiumIrradiance() {
  const sh = new SphericalHarmonics3();
  sh.set([
    new Vector3(0.46, 0.53, 0.62),
    new Vector3(0.015, 0.035, 0.065),
    new Vector3(0.12, 0.15, 0.2),
    new Vector3(-0.025, -0.008, 0.018),
    new Vector3(0.006, 0.009, 0.014),
    new Vector3(0.018, 0.026, 0.04),
    new Vector3(-0.035, -0.028, -0.018),
    new Vector3(-0.008, 0.002, 0.014),
    new Vector3(0.014, 0.018, 0.026),
  ]);
  return sh;
}

/**
 * Static spherical-harmonic irradiance baked for the stadium palette. A light
 * probe is evaluated inside the existing PBR shader, so it adds neither meshes
 * nor shadow maps nor extra draw calls.
 */
export function createBakedLightingPlugin(): PlayerPlugin {
  let probe: LightProbe | null = null;
  let previousBackground: Color | null = null;

  return {
    id: "baked-stadium-lighting",
    setup(context: PlayerPluginContext) {
      probe = new LightProbe(bakedStadiumIrradiance(), 0.58);
      probe.name = "baked-stadium-irradiance";
      context.scene.add(probe);

      if (context.scene.background instanceof Color) {
        previousBackground = context.scene.background.clone();
        context.scene.background.set(0x07111c);
      }
      context.container.dataset.bakedLighting = "sh-probe";
      context.container.dataset.bakedLightingDrawCalls = "0";
    },
    teardown(context: PlayerPluginContext) {
      if (probe) context.scene.remove(probe);
      probe = null;
      if (previousBackground && context.scene.background instanceof Color) {
        context.scene.background.copy(previousBackground);
      }
      previousBackground = null;
      delete context.container.dataset.bakedLighting;
      delete context.container.dataset.bakedLightingDrawCalls;
    },
  };
}
