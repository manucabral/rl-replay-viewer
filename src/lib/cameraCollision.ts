import { Vector3 } from "three";
import type {
  PlayerPlugin,
  PlayerRenderContext,
} from "@rlrml/player";

const CAMERA_MIN_HEIGHT = 18;
const CAMERA_MAX_HEIGHT = 2025;
const WALL_PADDING = 24;
// RL allows a recorded distance as low as 100 UU. Keep the guard below that
// value so it prevents clipping through the hitbox without rewriting presets.
// 72 UU only covers the center-to-nose distance of the smallest hitboxes;
// larger cars (Dominus, Breakout) clip during a fast ballcam <-> car-cam
// swing where the camera's path passes closer than that to the car body
// without ever reading as "closer than 72 from center". Raise the floor
// closer to the 100 UU ceiling for more swing clearance.
const MIN_FOLLOW_DISTANCE = 95;
// Both rates are per second of wall-clock time (not per frame), so the ease
// feels the same regardless of the render's current FPS target (30 or 60).
// Tightening still converges in ~2 frames at 30 FPS — fast enough that the
// camera never visibly clips through floor/ceiling/car — but no longer pops
// there in a single instantaneous frame.
const SNAP_SPEED_PER_SECOND = 24;
const RECOVERY_SPEED_PER_SECOND = 15;
const MAX_DELTA_SECONDS = 0.1;

/**
 * A zero-raycast emergency constraint for floor/ceiling and car clipping.
 * Rocket League lets the chase camera travel outside its transparent arena
 * shell, so horizontal wall clamping would incorrectly rewrite recorded views.
 */
export function createCameraCollisionPlugin(): PlayerPlugin {
  const target = new Vector3();
  const desired = new Vector3();
  const delta = new Vector3();
  const corrected = new Vector3();
  let previousCorrection = 1;
  let lastNow: number | null = null;

  return {
    id: "camera-collision",
    beforeRender(context: PlayerRenderContext) {
      if (
        context.state.cameraViewMode !== "follow" ||
        !context.state.attachedPlayerId
      ) {
        previousCorrection = 1;
        lastNow = null;
        return;
      }
      const now = performance.now();
      const dt =
        lastNow === null
          ? 1 / 60
          : Math.min(MAX_DELTA_SECONDS, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const followed = context.cars.find(
        (car) => car.id === context.state.attachedPlayerId,
      );
      if (!followed?.object3d) return;

      followed.object3d.getWorldPosition(target);
      desired.copy(context.camera.position);
      delta.subVectors(desired, target);
      let distance = delta.length();
      const expandedFromCar = distance < MIN_FOLLOW_DISTANCE;
      if (distance < 0.001) return;
      if (expandedFromCar) {
        delta.multiplyScalar(MIN_FOLLOW_DISTANCE / distance);
        distance = MIN_FOLLOW_DISTANCE;
      }

      let safeFraction = 1;
      const testAxis = (
        origin: number,
        direction: number,
        minimum: number,
        maximum: number,
      ) => {
        if (direction > 0 && origin + direction > maximum) {
          safeFraction = Math.min(
            safeFraction,
            (maximum - origin) / direction,
          );
        } else if (direction < 0 && origin + direction < minimum) {
          safeFraction = Math.min(
            safeFraction,
            (minimum - origin) / direction,
          );
        }
      };

      testAxis(
        target.y,
        delta.y,
        CAMERA_MIN_HEIGHT,
        CAMERA_MAX_HEIGHT,
      );

      const minimumFraction = Math.min(1, MIN_FOLLOW_DISTANCE / distance);
      if (safeFraction < 1) {
        safeFraction = Math.max(
          minimumFraction,
          safeFraction - WALL_PADDING / distance,
        );
      }
      // Tightening (obstruction detected) eases in fast; recovery (returning
      // to the recorded camera) eases out slower. Neither is instantaneous
      // anymore, so the correction never visibly pops in a single frame.
      previousCorrection =
        safeFraction < previousCorrection
          ? Math.max(
              safeFraction,
              previousCorrection - SNAP_SPEED_PER_SECOND * dt,
            )
          : Math.min(
              safeFraction,
              previousCorrection + RECOVERY_SPEED_PER_SECOND * dt,
            );
      previousCorrection = Math.max(previousCorrection, minimumFraction);
      if (previousCorrection >= 0.999 && !expandedFromCar) return;

      corrected.copy(delta).multiplyScalar(previousCorrection).add(target);
      corrected.y = Math.max(CAMERA_MIN_HEIGHT, corrected.y);
      context.camera.position.copy(corrected);
      context.camera.updateMatrixWorld();
    },
  };
}
