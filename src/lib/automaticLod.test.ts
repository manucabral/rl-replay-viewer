import { InstancedMesh, Object3D, Scene, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { carProxyDistance, createAutomaticLodPlugin } from "./automaticLod";

describe("carProxyDistance", () => {
  it("introduces geometric proxies progressively", () => {
    expect(carProxyDistance.high).toBe(Number.POSITIVE_INFINITY);
    expect(carProxyDistance.medium).toBeGreaterThan(carProxyDistance.low);
    expect(carProxyDistance.extreme).toBe(0);
  });

  it("does not upload hidden proxy matrices every frame at high quality", () => {
    const scene = new Scene();
    const actor = new Object3D();
    actor.userData = { isCar: true, team: 0 };
    const actors = { car: actor };
    const player = {
      actorManager: { actors },
      adapter: { playerList: [{ id: "car" }] },
    };
    const plugin = createAutomaticLodPlugin();
    plugin.setup?.({ scene, player } as never);
    const proxy = scene.getObjectByName("lod-car-proxies-0");
    expect(proxy).toBeInstanceOf(InstancedMesh);
    const instance = proxy as InstancedMesh;
    const version = instance.instanceMatrix.version;
    const context = {
      scene,
      player,
      camera: { position: new Vector3() },
    } as never;
    plugin.beforeRender?.(context);
    plugin.beforeRender?.(context);
    expect(instance.instanceMatrix.version).toBe(version);
  });
});
