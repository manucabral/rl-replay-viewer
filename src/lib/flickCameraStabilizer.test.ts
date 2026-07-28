import { Object3D, PerspectiveCamera, Scene } from "three";
import type { PlayerRenderContext } from "@rlrml/player";
import { describe, expect, it } from "vitest";
import { createFlickCameraStabilizerPlugin } from "./flickCameraStabilizer";

function contextAt(
  camera: PerspectiveCamera,
  car: Object3D,
  container: HTMLDivElement,
  time: number,
) {
  return {
    currentTime: time,
    time,
    camera,
    container,
    scene: new Scene(),
    state: {
      cameraViewMode: "follow",
      attachedPlayerId: "player",
      ballCamEnabled: false,
      effectiveBallCamEnabled: false,
    },
    cars: [{ id: "player", object3d: car }],
  } as unknown as PlayerRenderContext;
}

describe("deterministic follow camera safety", () => {
  it("preserves valid recorded cuts and flicks exactly", () => {
    const plugin = createFlickCameraStabilizerPlugin();
    const camera = new PerspectiveCamera();
    const car = new Object3D();
    const container = document.createElement("div");
    camera.position.set(0, 140, -300);
    plugin.beforeRender?.(contextAt(camera, car, container, 1));
    camera.position.set(0, 140, 300);
    plugin.beforeRender?.(contextAt(camera, car, container, 1.016));
    expect(camera.position.z).toBe(300);
    expect(container.dataset.flickCameraGuard).toBe("replay");
  });

  it("returns the same pose for the same replay transform after any frame path", () => {
    const solve = (intermediateFrames: number) => {
      const plugin = createFlickCameraStabilizerPlugin();
      const camera = new PerspectiveCamera();
      const car = new Object3D();
      const container = document.createElement("div");
      for (let frame = 0; frame < intermediateFrames; frame += 1) {
        camera.position.set(frame, 120, -270);
        plugin.beforeRender?.(contextAt(camera, car, container, frame / 60));
      }
      camera.position.set(35, 155, -310);
      plugin.beforeRender?.(contextAt(camera, car, container, 2));
      return camera.position.toArray();
    };
    expect(solve(30)).toEqual(solve(120));
  });

  it("applies only a deterministic clipping boundary", () => {
    const plugin = createFlickCameraStabilizerPlugin();
    const camera = new PerspectiveCamera();
    const car = new Object3D();
    const container = document.createElement("div");
    camera.position.set(0, 0, -10);
    plugin.beforeRender?.(contextAt(camera, car, container, 1));
    expect(camera.position.length()).toBeCloseTo(42);
    expect(container.dataset.flickCameraGuard).toBe("clipping");
  });
});
