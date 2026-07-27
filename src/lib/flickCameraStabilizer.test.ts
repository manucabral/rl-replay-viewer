import { Object3D, PerspectiveCamera, Scene } from "three";
import type { PlayerRenderContext } from "@rlrml/player";
import { describe, expect, it } from "vitest";
import { createFlickCameraStabilizerPlugin } from "./flickCameraStabilizer";

function contextAt(
  camera: PerspectiveCamera,
  car: Object3D,
  container: HTMLDivElement,
  time: number,
  ballCam = false,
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
      ballCamEnabled: ballCam,
      effectiveBallCamEnabled: ballCam,
    },
    cars: [
      {
        id: "player",
        object3d: car,
      },
    ],
  } as unknown as PlayerRenderContext;
}

describe("flick camera stabilizer", () => {
  it("clamps a one-frame 180 degree flip while airborne", () => {
    const plugin = createFlickCameraStabilizerPlugin();
    const camera = new PerspectiveCamera();
    const car = new Object3D();
    const container = document.createElement("div");
    car.position.y = 240;
    camera.position.set(0, 140, -300);
    plugin.beforeRender?.(contextAt(camera, car, container, 1));

    camera.position.set(0, 140, 300);
    plugin.beforeRender?.(contextAt(camera, car, container, 1.016));

    expect(container.dataset.flickCameraGuard).toBe("correcting");
    expect(Math.abs(camera.position.z)).toBeGreaterThan(250);
    expect(camera.position.z).toBeLessThan(0);
  });

  it("does not clamp a fast but continuous aerial turn (not a one-frame flip)", () => {
    const plugin = createFlickCameraStabilizerPlugin();
    const camera = new PerspectiveCamera();
    const car = new Object3D();
    const container = document.createElement("div");
    car.position.y = 240; // airborne
    const radius = 300;
    let angle = 0;
    camera.position.set(radius * Math.sin(angle), 140, radius * Math.cos(angle));
    plugin.beforeRender?.(contextAt(camera, car, container, 1));

    // ~0.5 rad/frame at 30Hz is a fast, legitimate continuous air-roll —
    // well under the ABRUPT_YAW one-frame-flip threshold (0.72 rad).
    for (let frame = 1; frame <= 5; frame += 1) {
      angle += 0.5;
      camera.position.set(
        radius * Math.sin(angle),
        140,
        radius * Math.cos(angle),
      );
      plugin.beforeRender?.(
        contextAt(camera, car, container, 1 + frame * (1 / 30)),
      );
    }

    expect(container.dataset.flickCameraGuard).toBe("ready");
    expect(camera.position.x).toBeCloseTo(radius * Math.sin(angle), 5);
    expect(camera.position.z).toBeCloseTo(radius * Math.cos(angle), 5);
  });

  it("does not alter a Ball Cam cut", () => {
    const plugin = createFlickCameraStabilizerPlugin();
    const camera = new PerspectiveCamera();
    const car = new Object3D();
    const container = document.createElement("div");
    car.position.y = 240;
    camera.position.set(0, 140, -300);
    plugin.beforeRender?.(contextAt(camera, car, container, 1, true));

    camera.position.set(0, 140, 300);
    plugin.beforeRender?.(contextAt(camera, car, container, 1.016, true));

    expect(container.dataset.flickCameraGuard).toBe("ready");
    expect(camera.position.z).toBe(300);
  });
});
