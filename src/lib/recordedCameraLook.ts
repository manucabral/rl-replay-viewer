import { Quaternion, Vector3 } from "three";
import type {
  PlayerPlugin,
  PlayerRenderContext,
} from "@rlrml/player";

interface RecordedCameraEntity {
  cameraPitch?: number;
  cameraYaw?: number;
  behindView?: boolean;
  isBallCam?: boolean;
}

const LOOK_EPSILON = 0.002;
const CAMERA_PIVOT_HEIGHT = 46;

/**
 * Restores the replay's continuous right-stick camera look and rear-view flag.
 * The stock camera plugin already applies the recorded menu preset and Ball
 * Cam; this plugin only adds channels that would otherwise be discarded.
 */
export function createRecordedCameraLookPlugin(): PlayerPlugin {
  const pivot = new Vector3();
  const offset = new Vector3();
  const right = new Vector3();
  const yawRotation = new Quaternion();
  const pitchRotation = new Quaternion();
  const rollFix = new Quaternion();
  const cameraForward = new Vector3();
  const cameraLocalUp = new Vector3();
  const worldUp = new Vector3(0, 1, 0);

  return {
    id: "recorded-camera-look",
    beforeRender(context: PlayerRenderContext) {
      const attachedId = context.state.attachedPlayerId;
      if (context.state.cameraViewMode !== "follow" || !attachedId) {
        delete context.container.dataset.recordedCameraInput;
        delete context.container.dataset.recordedCameraBallCam;
        delete context.container.dataset.recordedCameraYaw;
        delete context.container.dataset.recordedCameraPitch;
        return;
      }
      const car = context.cars.find((candidate) => candidate.id === attachedId);
      if (!car?.object3d) return;
      const entity = context.player.adapter.getPlayerById(
        attachedId,
      ) as RecordedCameraEntity | undefined;
      if (!entity) return;

      const behindView = Boolean(entity.behindView);
      const effectiveBallCam =
        context.state.effectiveBallCamEnabled ??
        context.state.ballCamEnabled ??
        entity.isBallCam ??
        true;
      context.container.dataset.recordedCameraInput = "active";
      context.container.dataset.recordedCameraBallCam = effectiveBallCam
        ? "on"
        : "off";
      context.container.dataset.recordedCameraYaw = (
        entity.cameraYaw ?? 0
      ).toFixed(3);
      context.container.dataset.recordedCameraPitch = (
        entity.cameraPitch ?? 0
      ).toFixed(3);
      // Ball Cam owns its look target. Only rear-view is allowed to override it.
      const ballCamOwnsLook = effectiveBallCam && !behindView;
      const yaw = (entity.cameraYaw ?? 0) + (behindView ? Math.PI : 0);
      const pitch = behindView ? 0 : (entity.cameraPitch ?? 0);
      const hasLookOverride =
        !ballCamOwnsLook &&
        (Math.abs(yaw) >= LOOK_EPSILON || Math.abs(pitch) >= LOOK_EPSILON);

      if (hasLookOverride) {
        car.object3d.getWorldPosition(pivot);
        pivot.y += CAMERA_PIVOT_HEIGHT;
        offset.subVectors(context.camera.position, pivot);
        yawRotation.setFromAxisAngle(worldUp, -yaw);
        offset.applyQuaternion(yawRotation);
        context.camera.quaternion.premultiply(yawRotation);
        if (Math.abs(pitch) >= LOOK_EPSILON) {
          // Degeneracy (offset nearly parallel to world-up) has to be tested
          // on the raw cross product. A fast diagonal flick can swing the
          // recorded pitch steep enough to push offset near-vertical for a
          // few frames; normalizing first turns that near-zero vector into
          // an arbitrary unit vector (numerical noise, not an error) that
          // still passes a post-normalize length check, so the pitch
          // rotation was being applied around an essentially random axis.
          right.crossVectors(worldUp, offset);
          const rightLengthSq = right.lengthSq();
          if (rightLengthSq > 1e-6) {
            right.multiplyScalar(1 / Math.sqrt(rightLengthSq));
            pitchRotation.setFromAxisAngle(right, pitch);
            offset.applyQuaternion(pitchRotation);
            context.camera.quaternion.premultiply(pitchRotation);
          }
        }
        context.camera.position.copy(pivot).add(offset);
        context.camera.up.copy(worldUp);
      }

      // The stock car/ball-cam blend builds its pose with a Matrix4.lookAt
      // that always uses a fixed (0,1,0) up. That construction is unstable
      // right when the look direction swings close to parallel with that
      // up vector — a hard jump easily pushes the look target close to
      // straight overhead — and can hand back a camera rolled upside-down.
      // Detect that (the camera's own "up" pointing down in world space)
      // and roll it back 180° around its forward axis; this only fixes the
      // twist, it never changes where the camera is aimed.
      cameraForward.set(0, 0, -1).applyQuaternion(context.camera.quaternion);
      cameraLocalUp.set(0, 1, 0).applyQuaternion(context.camera.quaternion);
      if (cameraLocalUp.y < 0 && cameraForward.lengthSq() > 1e-6) {
        rollFix.setFromAxisAngle(cameraForward.normalize(), Math.PI);
        context.camera.quaternion.premultiply(rollFix);
      }
      // Preserve the recorded menu angle already applied by the stock camera.
      // Rebuilding the quaternion with lookAt(pivot) erased that angle.
      context.camera.updateMatrixWorld();
    },
    teardown(context) {
      delete context.container.dataset.recordedCameraInput;
      delete context.container.dataset.recordedCameraBallCam;
      delete context.container.dataset.recordedCameraYaw;
      delete context.container.dataset.recordedCameraPitch;
    },
  };
}
