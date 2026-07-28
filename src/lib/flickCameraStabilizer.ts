import { Vector3 } from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

const MIN_SAFE_DISTANCE = 42;

/**
 * Final safety pass for Follow.
 *
 * The replay camera is intentionally left untouched when its transform is
 * valid: recorded flicks, flips, cuts, swivel, Ball Cam and rear view are all
 * authoritative. The previous path-dependent rate limiter accumulated a
 * different correction at 30 and 60 FPS. This pass has no clock or history;
 * for a given replay pose it therefore produces the same output regardless of
 * render FPS or playback speed.
 */
export function createFlickCameraStabilizerPlugin(): PlayerPlugin {
  const pivot = new Vector3();
  const offset = new Vector3();

  const reset = (context?: PlayerPluginContext) => {
    if (!context) return;
    delete context.container.dataset.flickCameraGuard;
    delete context.container.dataset.flickCameraCorrection;
  };

  return {
    id: "follow-camera-safety",
    beforeRender(context: PlayerRenderContext) {
      const playerId = context.state.attachedPlayerId;
      if (context.state.cameraViewMode !== "follow" || !playerId) {
        reset(context);
        return;
      }
      const car = context.cars.find((candidate) => candidate.id === playerId);
      if (!car?.object3d) return;
      const camera = context.camera;
      const valid =
        Number.isFinite(camera.position.x) &&
        Number.isFinite(camera.position.y) &&
        Number.isFinite(camera.position.z) &&
        Number.isFinite(camera.quaternion.x) &&
        Number.isFinite(camera.quaternion.y) &&
        Number.isFinite(camera.quaternion.z) &&
        Number.isFinite(camera.quaternion.w);
      if (!valid) {
        car.object3d.getWorldPosition(pivot);
        camera.position.set(pivot.x, pivot.y + 120, pivot.z - 270);
        camera.lookAt(pivot);
        camera.updateMatrixWorld();
        context.container.dataset.flickCameraGuard = "invalid-reset";
        context.container.dataset.flickCameraCorrection = "invalid";
        return;
      }

      car.object3d.getWorldPosition(pivot);
      offset.subVectors(camera.position, pivot);
      const distance = offset.length();
      if (distance > 0 && distance < MIN_SAFE_DISTANCE) {
        offset.multiplyScalar(MIN_SAFE_DISTANCE / distance);
        camera.position.copy(pivot).add(offset);
        camera.updateMatrixWorld();
        context.container.dataset.flickCameraGuard = "clipping";
        context.container.dataset.flickCameraCorrection = (
          MIN_SAFE_DISTANCE - distance
        ).toFixed(3);
      } else {
        context.container.dataset.flickCameraGuard = "replay";
        context.container.dataset.flickCameraCorrection = "0.000";
      }
    },
    teardown(context) {
      reset(context);
    },
  };
}
