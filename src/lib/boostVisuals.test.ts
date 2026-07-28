import {
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Scene,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import type { PlayerPluginContext } from "@rlrml/player";
import { createCulledBoostTrailsPlugin } from "./culledBoostTrails";
import { createLightweightBoostPadsPlugin } from "./lightweightBoostPads";

function context(scene: Scene, boostPads = new Map()) {
  const container = document.createElement("div");
  return {
    scene,
    container,
    player: {
      adapter: {
        playerList: [{ id: "player-1" }],
        boostPads,
      },
    },
  } as unknown as PlayerPluginContext;
}

describe("yellow boost visuals", () => {
  it("keeps available pads full size and shrinks depleted pads to zero", () => {
    const scene = new Scene();
    const plugin = createLightweightBoostPadsPlugin();
    const pad = {
      isBig: false,
      isAvailable: true,
      position: { x: 0, y: 0 },
    };
    const pluginContext = context(scene, new Map([[0, pad]]));
    plugin.setup?.(pluginContext);
    const shell = scene.getObjectByName("boost-pad-small-shell") as InstancedMesh;
    expect((shell.material as MeshBasicMaterial).color.getHex()).toBe(
      0xffd83d,
    );
    const matrix = new Matrix4();
    const scale = new Vector3();
    shell.getMatrixAt(0, matrix);
    matrix.decompose(new Vector3(), new Quaternion(), scale);
    expect(scale.x).toBeCloseTo(1);
    plugin.teardown?.(pluginContext);

    const depletedScene = new Scene();
    const depletedPlugin = createLightweightBoostPadsPlugin();
    pad.isAvailable = false;
    const depletedContext = context(depletedScene, new Map([[0, pad]]));
    depletedPlugin.setup?.(depletedContext);
    const depletedShell = depletedScene.getObjectByName(
      "boost-pad-small-shell",
    ) as InstancedMesh;
    const depletedScale = new Vector3();
    depletedShell.getMatrixAt(0, matrix);
    matrix.decompose(new Vector3(), new Quaternion(), depletedScale);
    expect(depletedScale.x).toBeCloseTo(0);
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
    expect((small.material as MeshBasicMaterial).color.getHex()).toBe(
      0xffd83d,
    );
    expect((big.material as MeshBasicMaterial).color.getHex()).toBe(
      0xffb000,
    );
    small.geometry.computeBoundingSphere();
    big.geometry.computeBoundingSphere();
    expect(big.geometry.boundingSphere!.radius).toBeGreaterThan(
      small.geometry.boundingSphere!.radius,
    );
    plugin.teardown?.(pluginContext);
  });

  it("places the canonical 28/6 layout on the pitch without drawing through geometry", () => {
    const scene = new Scene();
    const pads = new Map<number, {
      isBig: boolean;
      isAvailable: boolean;
      position: { x: number; y: number };
    }>();
    for (let index = 0; index < 28; index += 1) {
      pads.set(index, {
        isBig: false,
        isAvailable: true,
        position: { x: index === 0 ? 1024 : index * 10, y: index === 0 ? -2816 : index * 20 },
      });
    }
    for (let index = 28; index < 34; index += 1) {
      pads.set(index, {
        isBig: true,
        isAvailable: true,
        position: { x: index * 10, y: index * 20 },
      });
    }
    const plugin = createLightweightBoostPadsPlugin();
    const pluginContext = context(scene, pads);
    plugin.setup?.(pluginContext);
    const shell = scene.getObjectByName("boost-pad-small-shell") as InstancedMesh;
    const matrix = new Matrix4();
    const position = new Vector3();
    shell.getMatrixAt(0, matrix);
    matrix.decompose(position, new Quaternion(), new Vector3());
    expect(position.toArray()).toEqual([1024, 20, -2816]);
    expect((shell.material as MeshBasicMaterial).depthTest).toBe(true);
    expect(pluginContext.container.dataset.boostPadLayout).toBe("34-valid");
    expect(pluginContext.container.dataset.boostPadSmallCount).toBe("28");
    expect(pluginContext.container.dataset.boostPadBigCount).toBe("6");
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
