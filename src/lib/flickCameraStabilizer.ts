import { Quaternion, Vector3 } from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

const MAX_AIR_YAW_RATE = 4.2;
const MAX_GROUND_YAW_RATE = 8.5;
const ABRUPT_YAW = 0.72;

function wrappedAngle(value: number) {
  let result = value;
  while (result > Math.PI) result -= Math.PI * 2;
  while (result < -Math.PI) result += Math.PI * 2;
  return result;
}

/**
 * Guards the stock chase camera from choosing the opposite car-forward vector
 * for one frame during a dodge/flick. It rotates the already resolved camera
 * pose as a unit, preserving FOV, recorded look and distance.
 */
export function createFlickCameraStabilizerPlugin(): PlayerPlugin {
  const pivot = new Vector3();
  const offset = new Vector3();
  const carUp = new Vector3();
  const worldUp = new Vector3(0, 1, 0);
  const correction = new Quaternion();
  let lastPlayerId: string | null = null;
  let lastTime = Number.NaN;
  let lastAzimuth = Number.NaN;

  const reset = (context?: PlayerPluginContext) => {
    lastPlayerId = null;
    lastTime = Number.NaN;
    lastAzimuth = Number.NaN;
    if (context) {
      delete context.container.dataset.flickCameraGuard;
      delete context.container.dataset.flickCameraCorrection;
    }
  };

  return {
    id: "flick-camera-stabilizer",
    beforeRender(context: PlayerRenderContext) {
      const playerId = context.state.attachedPlayerId;
      if (context.state.cameraViewMode !== "follow" || !playerId) {
        reset(context);
        return;
      }
      const car = context.cars.find((candidate) => candidate.id === playerId);
      if (!car?.object3d) return;

      car.object3d.getWorldPosition(pivot);
      offset.subVectors(context.camera.position, pivot);
      const horizontalDistance = Math.hypot(offset.x, offset.z);
      if (horizontalDistance < 20) return;
      const azimuth = Math.atan2(offset.x, offset.z);
      const elapsed = context.currentTime - lastTime;
      const changedTarget = lastPlayerId !== playerId;
      const discontinuity =
        !Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 0.3;
      if (changedTarget || discontinuity || !Number.isFinite(lastAzimuth)) {
        lastPlayerId = playerId;
        lastTime = context.currentTime;
        lastAzimuth = azimuth;
        context.container.dataset.flickCameraGuard = "ready";
        context.container.dataset.flickCameraCorrection = "0.000";
        return;
      }

      const effectiveBallCam =
        context.state.effectiveBallCamEnabled ??
        context.state.ballCamEnabled ??
        false;
      carUp.set(0, 1, 0).applyQuaternion(car.object3d.quaternion);
      const airborne = pivot.y > 115 || carUp.y < 0.62;
      const delta = wrappedAngle(azimuth - lastAzimuth);
      const abrupt = Math.abs(delta) > ABRUPT_YAW;
      const maxRate = airborne ? MAX_AIR_YAW_RATE : MAX_GROUND_YAW_RATE;
      const maximumStep = Math.max(0.045, maxRate * elapsed);

      let appliedAzimuth = azimuth;
      let correctionAngle = 0;
      // Only a genuine one-frame jump (`abrupt`) is a flip artifact worth
      // clamping. Gating on `airborne` alone used to rate-limit ANY fast
      // aerial yaw, including a real, continuous air-roll the recorded
      // camera legitimately tracked — the camera visibly lagged behind the
      // car's actual spin, and each engage/release of the clamp read as a
      // stutter. `airborne` still narrows how gently the clamp eases once a
      // real jump is caught.
      if (!effectiveBallCam && abrupt && Math.abs(delta) > maximumStep) {
        appliedAzimuth =
          lastAzimuth + Math.sign(delta) * Math.min(Math.abs(delta), maximumStep);
        correctionAngle = wrappedAngle(appliedAzimuth - azimuth);
        correction.setFromAxisAngle(worldUp, correctionAngle);
        offset.applyQuaternion(correction);
        context.camera.position.copy(pivot).add(offset);
        context.camera.quaternion.premultiply(correction);
        context.camera.updateMatrixWorld();
        context.container.dataset.flickCameraGuard = "correcting";
      } else {
        context.container.dataset.flickCameraGuard = "ready";
      }
      context.container.dataset.flickCameraCorrection =
        correctionAngle.toFixed(3);
      lastPlayerId = playerId;
      lastTime = context.currentTime;
      lastAzimuth = wrappedAngle(appliedAzimuth);
    },
    teardown(context: PlayerPluginContext) {
      reset(context);
    },
  };
}
