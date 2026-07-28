import { Color, InstancedMesh, MeshBasicMaterial, Scene } from "three";
import { describe, expect, it } from "vitest";
import type { PlayerPluginContext } from "@rlrml/player";
import { createCulledBoostTrailsPlugin } from "./culledBoostTrails";
import { createLightweightBoostPadsPlugin } from "./lightweightBoostPads";

function context(scene: Scene, boostPads = new Map()) {
  return {
    scene,
    player: {
      adapter: {
        playerList: [{ id: "player-1" }],
        boostPads,
      },
    },
  } as unknown as PlayerPluginContext;
}

describe("yellow boost visuals", () => {
  it("keeps available and depleted pads in the yellow range", () => {
    const scene = new Scene();
    const plugin = createLightweightBoostPadsPlugin();
    const pad = {
      isBig: false,
      isAvailable: true,
      position: { x: 0, y: 0 },
    };
    const pluginContext = context(scene, new Map([[0, pad]]));
    plugin.setup?.(pluginContext);
    const shell = scene.getObjectByName(
      "boost-pad-small-shell",
    ) as InstancedMesh;
    const color = new Color();
    shell.getColorAt(0, color);
    expect(color.getHex()).toBe(0xffd83d);
    plugin.teardown?.(pluginContext);

    const depletedScene = new Scene();
    const depletedPlugin = createLightweightBoostPadsPlugin();
    pad.isAvailable = false;
    const depletedContext = context(
      depletedScene,
      new Map([[0, pad]]),
    );
    depletedPlugin.setup?.(depletedContext);
    const depletedShell = depletedScene.getObjectByName(
      "boost-pad-small-shell",
    ) as InstancedMesh;
    depletedShell.getColorAt(0, color);
    expect(color.getHex()).toBe(0xa88b28);
    depletedPlugin.teardown?.(depletedContext);
  });

  it("uses distinct yellow tones and sizes for small and full pads", () => {
    const scene = new Scene();
    const plugin = createLightweightBoostPadsPlugin();
    const pluginContext = context(
      scene,
      new Map([
        [0, { isBig: false, isAvailable: true, position: { x: 0, y: 0 } }],
        [1, { isBig: true, isAvailable: true, position: { x: 100, y: 0 } }],
      ]),
    );
    plugin.setup?.(pluginContext);
    const small = scene.getObjectByName("boost-pad-small-shell") as InstancedMesh;
    const big = scene.getObjectByName("boost-pad-big-shell") as InstancedMesh;
    const color = new Color();
    small.getColorAt(0, color);
    expect(color.getHex()).toBe(0xffd83d);
    big.getColorAt(0, color);
    expect(color.getHex()).toBe(0xffb000);
    small.geometry.computeBoundingSphere();
    big.geometry.computeBoundingSphere();
    expect(big.geometry.boundingSphere!.radius).toBeGreaterThan(
      small.geometry.boundingSphere!.radius,
    );
    plugin.teardown?.(pluginContext);
  });

  it("uses a bright yellow additive material for car boost trails", () => {
    const scene = new Scene();
    const plugin = createCulledBoostTrailsPlugin();
    const pluginContext = context(scene);
    plugin.setup?.(pluginContext);
    const outer = scene.getObjectByName(
      "culled-boost-trails-outer",
    ) as InstancedMesh;
    const material = outer.material as MeshBasicMaterial;
    expect(material.color.getHex()).toBe(0xffc400);
    expect(material.toneMapped).toBe(false);
    plugin.teardown?.(pluginContext);
  });
});
