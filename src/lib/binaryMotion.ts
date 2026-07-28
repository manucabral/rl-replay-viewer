import type {
  RawReplayFramesData,
  ReplayPlayer,
  SubtrActorPlayer,
} from "@rlrml/player";
import type { LivePlayInterval } from "./livePlay";

const MOTION_STRIDE = 16;
const FLAG_STRIDE = 5;
const INPUT_STRIDE = 5;
const CAMERA_STRIDE = 2;
const LOOK_STRIDE = 5;
const HAS_ROTATION = 1;
const HAS_ANGULAR_VELOCITY = 2;
const IS_SLEEPING = 4;

interface FloatTrackDescriptor {
  offset: number;
  count: number;
  stride: number;
}

interface BinaryPlayerInfo {
  id: string;
  name: string;
  team: number;
  carName: string;
  hitboxType: string;
  cameraSettings: {
    fov: number;
    height: number;
    angle: number;
    distance: number;
    stiffness: number;
    swivelSpeed: number;
    transitionSpeed?: number;
  } | null;
}

interface BinaryPlayerDescriptor {
  info: BinaryPlayerInfo;
  motion: FloatTrackDescriptor;
  flags: FloatTrackDescriptor;
  /** time, jump, double jump, dodge, powerslide */
  inputs: FloatTrackDescriptor;
  camera: FloatTrackDescriptor;
  look: FloatTrackDescriptor;
}

interface BinaryBoostPadDescriptor {
  index: number;
  isBig: boolean;
  position: Vec3;
  events: Array<{ time: number; available: boolean }>;
}

export interface ReplayAnalysisTrack {
  id: string;
  name: string;
  team: number;
  /** time, world x/y/z, speed (UU/s), boost, boosting */
  samples: Float32Array;
  stride: 7;
}

export interface ReplayAnalysisBoostPad {
  index: number;
  isBig: boolean;
  position: Vec3;
  events: Array<{ time: number; available: boolean }>;
}

export interface ReplayAnalysisDataset {
  duration: number;
  /** Playable intervals excluding countdowns, goal transitions and post-match. */
  liveIntervals?: LivePlayInterval[];
  liveDuration?: number;
  /** time, world x/y/z, speed (UU/s) */
  ball: Float32Array;
  ballStride: 5;
  players: ReplayAnalysisTrack[];
  /** Static pad positions plus their availability timeline for tactical maps. */
  boostPads?: ReplayAnalysisBoostPad[];
}

export interface BinaryMotionDescriptor {
  version: 3;
  duration: number;
  rawStartTime: number;
  frameCount: number;
  frameTimes: FloatTrackDescriptor;
  ball: FloatTrackDescriptor;
  players: BinaryPlayerDescriptor[];
  boostPads: BinaryBoostPadDescriptor[];
  rawMeta: RawReplayFramesData["meta"];
  floatCount: number;
  sourceFrameJsonBytes: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function standardSoccarBoostPads(): BinaryBoostPadDescriptor[] {
  const pads: BinaryBoostPadDescriptor[] = [];
  const add = (x: number, y: number, z: number, isBig: boolean) => {
    pads.push({
      index: pads.length,
      isBig,
      position: { x, y, z },
      events: [],
    });
  };
  const mirrorX = (
    x: number,
    y: number,
    z: number,
    isBig: boolean,
  ) => {
    add(-x, y, z, isBig);
    add(x, y, z, isBig);
  };
  const mirrorY = (
    x: number,
    y: number,
    z: number,
    isBig: boolean,
  ) => {
    add(x, -y, z, isBig);
    add(x, y, z, isBig);
  };
  const mirrorBoth = (
    x: number,
    y: number,
    z: number,
    isBig: boolean,
  ) => {
    mirrorX(x, -y, z, isBig);
    mirrorX(x, y, z, isBig);
  };

  mirrorY(0, 4240, 70, false);
  mirrorBoth(1792, 4184, 70, false);
  mirrorBoth(3072, 4096, 73, true);
  mirrorBoth(940, 3308, 70, false);
  mirrorY(0, 2816, 70, false);
  mirrorBoth(3584, 2484, 70, false);
  mirrorBoth(1788, 2300, 70, false);
  mirrorBoth(2048, 1036, 70, false);
  mirrorY(0, 1024, 70, false);
  mirrorX(3584, 0, 73, true);
  mirrorX(1024, 0, 70, false);
  return pads;
}

interface Quat extends Vec3 {
  w: number;
}

interface MotionKeyframe {
  time: number;
  frame: number;
  position: Vec3;
  rotation: Quat | null;
  velocity: Vec3;
  angularVelocity?: Vec3 | null;
  sleeping: boolean;
}

interface PlayerFlag {
  time: number;
  boost: number;
  isBoosting: boolean;
  present: boolean;
  steer: number;
}

interface CameraFlag {
  time: number;
  ballCam: boolean | null;
}

interface RecordedLookFrame {
  time: number;
  pitch: number;
  yaw: number;
  behindView: boolean;
  driving: boolean;
}

interface NativeInputFrame {
  time: number;
  jump: boolean;
  doubleJump: boolean;
  dodge: boolean;
  powerslide: boolean;
}

interface AdapterInternals {
  frameTimes: number[];
  playerList: BinaryPlayerInfo[];
  getTimelines(): {
    ballTimeline: MotionKeyframe[];
    playerTimelines: Record<string, MotionKeyframe[]>;
  };
  _playerFlags: Record<string, PlayerFlag[]>;
  _playerCameraEvents: Record<string, CameraFlag[]>;
  boostPads: Map<
    number,
    {
      isBig: boolean;
      position: Vec3;
      events: Array<{ time: number; available: boolean }>;
    }
  >;
  duration: number;
  rawStartTime: number;
}

function track(offset: number, count: number, stride: number) {
  return { offset, count, stride };
}

function rawPlayerId(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (value && typeof value === "object") {
    const [kind, id] = Object.entries(value)[0] ?? ["Unknown", "unknown"];
    return typeof id === "string" || typeof id === "number"
      ? `${kind}:${id}`
      : `${kind}:${JSON.stringify(id)}`;
  }
  return JSON.stringify(value);
}

function cameraAxis(value: number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return (value > 127 ? value - 256 : value) * Math.PI / 128;
}

function compileRecordedLook(
  rawReplay: RawReplayFramesData | undefined,
  source: AdapterInternals,
): Map<string, RecordedLookFrame[]> {
  const result = new Map<string, RecordedLookFrame[]>();
  if (!rawReplay) return result;
  const raw = rawReplay as unknown as {
    frame_data: {
      metadata_frames: Array<{ time: number }>;
      players: Array<
        [
          unknown,
          {
            frames: Array<
              | "Empty"
              | {
                  Data: {
                    camera?: {
                      pitch?: number | null;
                      yaw?: number | null;
                    };
                  };
                }
            >;
          },
        ]
      >;
    };
    player_camera_events?: Array<
      [
        unknown,
        Array<{
          frame: number;
          behind_view_active: boolean | null;
          driving: boolean | null;
        }>,
      ]
    >;
  };
  const togglesById = new Map(
    (raw.player_camera_events ?? []).map(([id, events]) => [
      rawPlayerId(id),
      events,
    ]),
  );
  const validIds = new Set(source.playerList.map((player) => player.id));
  for (const [remoteId, player] of raw.frame_data.players) {
    const id = rawPlayerId(remoteId);
    if (!validIds.has(id)) continue;
    const toggles = togglesById.get(id) ?? [];
    let toggleIndex = 0;
    let behindView = false;
    let driving = true;
    const frames: RecordedLookFrame[] = [];
    for (let frameIndex = 0; frameIndex < player.frames.length; frameIndex += 1) {
      while (
        toggleIndex < toggles.length &&
        toggles[toggleIndex].frame <= frameIndex
      ) {
        const toggle = toggles[toggleIndex];
        if (toggle.behind_view_active !== null) {
          behindView = toggle.behind_view_active;
        }
        if (toggle.driving !== null) driving = toggle.driving;
        toggleIndex += 1;
      }
      const frame = player.frames[frameIndex];
      if (frame === "Empty") continue;
      const time = Math.max(
        0,
        (raw.frame_data.metadata_frames[frameIndex]?.time ??
          source.rawStartTime) - source.rawStartTime,
      );
      frames.push({
        time,
        pitch: cameraAxis(frame.Data.camera?.pitch),
        yaw: cameraAxis(frame.Data.camera?.yaw),
        behindView,
        driving,
      });
    }
    result.set(id, frames);
  }
  return result;
}

function compileNativeInputs(
  rawReplay: RawReplayFramesData | undefined,
  source: AdapterInternals,
): Map<string, NativeInputFrame[]> {
  const result = new Map<string, NativeInputFrame[]>();
  if (!rawReplay) return result;
  const raw = rawReplay as unknown as {
    frame_data: {
      metadata_frames: Array<{ time: number }>;
      players: Array<
        [
          unknown,
          {
            frames: Array<
              | "Empty"
              | {
                  Data: {
                    jump_active?: boolean;
                    double_jump_active?: boolean;
                    dodge_active?: boolean;
                    powerslide_active?: boolean;
                  };
                }
            >;
          },
        ]
      >;
    };
  };
  const validIds = new Set(source.playerList.map((player) => player.id));
  for (const [remoteId, player] of raw.frame_data.players) {
    const id = rawPlayerId(remoteId);
    if (!validIds.has(id)) continue;
    const frames: NativeInputFrame[] = [];
    let previousMask = -1;
    for (let index = 0; index < player.frames.length; index += 1) {
      const frame = player.frames[index];
      if (frame === "Empty") continue;
      const data = frame.Data;
      const mask =
        (data.jump_active ? 1 : 0) |
        (data.double_jump_active ? 2 : 0) |
        (data.dodge_active ? 4 : 0) |
        (data.powerslide_active ? 8 : 0);
      // State changes are sufficient for edge-triggered mechanics and keep
      // the descriptor compact even for long replays.
      if (mask === previousMask) continue;
      previousMask = mask;
      frames.push({
        time: Math.max(
          0,
          (raw.frame_data.metadata_frames[index]?.time ?? source.rawStartTime) -
            source.rawStartTime,
        ),
        jump: Boolean(mask & 1),
        doubleJump: Boolean(mask & 2),
        dodge: Boolean(mask & 4),
        powerslide: Boolean(mask & 8),
      });
    }
    result.set(id, frames);
  }
  return result;
}

/**
 * Runs only inside the parser Worker. The object-based adapter is temporary;
 * its renderer-ready transforms are flattened before it can reach the UI
 * thread or IndexedDB.
 */
export function packBinaryMotion(
  adapter: SubtrActorPlayer,
  rawMeta: RawReplayFramesData["meta"],
  sourceFrameJsonBytes = 0,
  rawReplay?: RawReplayFramesData,
): { descriptor: BinaryMotionDescriptor; buffer: ArrayBuffer } {
  const source = adapter as unknown as AdapterInternals;
  const timelines = source.getTimelines();
  const recordedLook = compileRecordedLook(rawReplay, source);
  const nativeInputs = compileNativeInputs(rawReplay, source);
  let offset = 0;
  const frameTimesDescriptor = track(offset, source.frameTimes.length, 1);
  offset += source.frameTimes.length;
  const ballDescriptor = track(
    offset,
    timelines.ballTimeline.length,
    MOTION_STRIDE,
  );
  offset += timelines.ballTimeline.length * MOTION_STRIDE;

  const players = source.playerList.map((info) => {
    const motionFrames = timelines.playerTimelines[info.name] ?? [];
    const flagFrames = source._playerFlags[info.name] ?? [];
    const cameraFrames = source._playerCameraEvents[info.name] ?? [];
    const motion = track(offset, motionFrames.length, MOTION_STRIDE);
    offset += motionFrames.length * MOTION_STRIDE;
    const flags = track(offset, flagFrames.length, FLAG_STRIDE);
    offset += flagFrames.length * FLAG_STRIDE;
    const inputFrames = nativeInputs.get(info.id) ?? [];
    const inputs = track(offset, inputFrames.length, INPUT_STRIDE);
    offset += inputFrames.length * INPUT_STRIDE;
    const camera = track(offset, cameraFrames.length, CAMERA_STRIDE);
    offset += cameraFrames.length * CAMERA_STRIDE;
    const lookFrames = recordedLook.get(info.id) ?? [];
    const look = track(offset, lookFrames.length, LOOK_STRIDE);
    offset += lookFrames.length * LOOK_STRIDE;
    return { info, motion, flags, inputs, camera, look };
  });

  const values = new Float32Array(offset);
  values.set(source.frameTimes, frameTimesDescriptor.offset);

  const writeMotion = (
    descriptor: FloatTrackDescriptor,
    frames: MotionKeyframe[],
  ) => {
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index];
      const base = descriptor.offset + index * MOTION_STRIDE;
      values[base] = frame.time;
      values[base + 1] = frame.position.x;
      values[base + 2] = frame.position.y;
      values[base + 3] = frame.position.z;
      values[base + 4] = frame.rotation?.x ?? 0;
      values[base + 5] = frame.rotation?.y ?? 0;
      values[base + 6] = frame.rotation?.z ?? 0;
      values[base + 7] = frame.rotation?.w ?? 1;
      values[base + 8] = frame.velocity.x;
      values[base + 9] = frame.velocity.y;
      values[base + 10] = frame.velocity.z;
      values[base + 11] = frame.angularVelocity?.x ?? 0;
      values[base + 12] = frame.angularVelocity?.y ?? 0;
      values[base + 13] = frame.angularVelocity?.z ?? 0;
      values[base + 14] = frame.frame;
      values[base + 15] =
        (frame.rotation ? HAS_ROTATION : 0) |
        (frame.angularVelocity ? HAS_ANGULAR_VELOCITY : 0) |
        (frame.sleeping ? IS_SLEEPING : 0);
    }
  };

  writeMotion(ballDescriptor, timelines.ballTimeline);
  for (const player of players) {
    writeMotion(
      player.motion,
      timelines.playerTimelines[player.info.name] ?? [],
    );
    const flagFrames = source._playerFlags[player.info.name] ?? [];
    for (let index = 0; index < flagFrames.length; index += 1) {
      const frame = flagFrames[index];
      const base = player.flags.offset + index * FLAG_STRIDE;
      values[base] = frame.time;
      values[base + 1] = frame.boost;
      values[base + 2] = frame.isBoosting ? 1 : 0;
      values[base + 3] = frame.steer;
      values[base + 4] = frame.present ? 1 : 0;
    }
    const cameraFrames = source._playerCameraEvents[player.info.name] ?? [];
    const inputFrames = nativeInputs.get(player.info.id) ?? [];
    for (let index = 0; index < inputFrames.length; index += 1) {
      const frame = inputFrames[index];
      const base = player.inputs.offset + index * INPUT_STRIDE;
      values[base] = frame.time;
      values[base + 1] = frame.jump ? 1 : 0;
      values[base + 2] = frame.doubleJump ? 1 : 0;
      values[base + 3] = frame.dodge ? 1 : 0;
      values[base + 4] = frame.powerslide ? 1 : 0;
    }
    for (let index = 0; index < cameraFrames.length; index += 1) {
      const frame = cameraFrames[index];
      const base = player.camera.offset + index * CAMERA_STRIDE;
      values[base] = frame.time;
      values[base + 1] =
        frame.ballCam === null ? -1 : frame.ballCam ? 1 : 0;
    }
    const lookFrames = recordedLook.get(player.info.id) ?? [];
    for (let index = 0; index < lookFrames.length; index += 1) {
      const frame = lookFrames[index];
      const base = player.look.offset + index * LOOK_STRIDE;
      values[base] = frame.time;
      values[base + 1] = frame.pitch;
      values[base + 2] = frame.yaw;
      values[base + 3] = frame.behindView ? 1 : 0;
      values[base + 4] = frame.driving ? 1 : 0;
    }
  }

  const boostPads = Array.from(source.boostPads.entries()).map(
    ([index, pad]) => ({
      index,
      isBig: pad.isBig,
      position: pad.position,
      events: pad.events,
    }),
  );
  return {
    buffer: values.buffer,
    descriptor: {
      version: 3,
      duration: source.duration,
      rawStartTime: source.rawStartTime,
      frameCount: source.frameTimes.length,
      frameTimes: frameTimesDescriptor,
      ball: ballDescriptor,
      players,
      boostPads,
      rawMeta,
      floatCount: values.length,
      sourceFrameJsonBytes,
    },
  };
}

interface RuntimeTrack extends FloatTrackDescriptor {
  cursor: number;
}

interface MotionEntity {
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
  angularVelocity: Vec3;
  sleeping: boolean;
  visible: boolean;
}

interface PlayerEntity extends MotionEntity, BinaryPlayerInfo {
  steer: number;
  boost: number;
  isBoosting: boolean;
  isSupersonic: boolean;
  isKickoffReset: boolean;
  isVisible: boolean;
  isBallCam: boolean;
  cameraPitch: number;
  cameraYaw: number;
  behindView: boolean;
  driving: boolean;
  jumpActive: boolean;
  doubleJumpActive: boolean;
  dodgeActive: boolean;
  powerslideActive: boolean;
}

interface RuntimePlayer {
  entity: PlayerEntity;
  motion: RuntimeTrack;
  flags: RuntimeTrack;
  inputs: RuntimeTrack;
  camera: RuntimeTrack;
  look: RuntimeTrack;
}

interface RuntimeBoostPad {
  isBig: boolean;
  position: Vec3;
  events: Array<{ time: number; available: boolean }>;
  isAvailable: boolean;
  cursor: number;
}

function runtimeTrack(descriptor: FloatTrackDescriptor): RuntimeTrack {
  return { ...descriptor, cursor: 0 };
}

function motionEntity(): MotionEntity {
  return {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    sleeping: false,
    visible: true,
  };
}

function timeAt(
  values: Float32Array,
  trackDescriptor: FloatTrackDescriptor,
  index: number,
): number {
  return values[
    trackDescriptor.offset + index * trackDescriptor.stride
  ];
}

function lowerFrameIndex(
  values: Float32Array,
  trackDescriptor: RuntimeTrack,
  time: number,
): number {
  const { count } = trackDescriptor;
  if (count <= 1) {
    trackDescriptor.cursor = 0;
    return count - 1;
  }
  if (time <= timeAt(values, trackDescriptor, 0)) {
    trackDescriptor.cursor = 0;
    return 0;
  }
  if (time >= timeAt(values, trackDescriptor, count - 1)) {
    trackDescriptor.cursor = count - 1;
    return count - 1;
  }

  let cursor = Math.min(trackDescriptor.cursor, count - 2);
  const currentTime = timeAt(values, trackDescriptor, cursor);
  const nextTime = timeAt(values, trackDescriptor, cursor + 1);
  if (currentTime <= time && time < nextTime) return cursor;

  if (time >= nextTime) {
    const limit = Math.min(count - 1, cursor + 8);
    while (
      cursor < limit &&
      time >= timeAt(values, trackDescriptor, cursor + 1)
    ) {
      cursor += 1;
    }
    if (
      cursor === count - 1 ||
      time < timeAt(values, trackDescriptor, cursor + 1)
    ) {
      trackDescriptor.cursor = cursor;
      return cursor;
    }
  } else {
    const limit = Math.max(0, cursor - 8);
    while (cursor > limit && time < timeAt(values, trackDescriptor, cursor)) {
      cursor -= 1;
    }
    if (
      time >= timeAt(values, trackDescriptor, cursor) &&
      time < timeAt(values, trackDescriptor, cursor + 1)
    ) {
      trackDescriptor.cursor = cursor;
      return cursor;
    }
  }

  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (timeAt(values, trackDescriptor, middle) <= time) low = middle;
    else high = middle - 1;
  }
  trackDescriptor.cursor = low;
  return low;
}

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

function slerpQuaternions(
  target: Quat,
  ax: number,
  ay: number,
  az: number,
  aw: number,
  bx: number,
  by: number,
  bz: number,
  bw: number,
  alpha: number,
): void {
  let cosine = ax * bx + ay * by + az * bz + aw * bw;
  if (cosine < 0) {
    cosine = -cosine;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let left: number;
  let right: number;
  if (cosine > 0.9995) {
    left = 1 - alpha;
    right = alpha;
  } else {
    const angle = Math.acos(Math.min(1, cosine));
    const inverseSin = 1 / Math.sin(angle);
    left = Math.sin((1 - alpha) * angle) * inverseSin;
    right = Math.sin(alpha * angle) * inverseSin;
  }
  target.x = ax * left + bx * right;
  target.y = ay * left + by * right;
  target.z = az * left + bz * right;
  target.w = aw * left + bw * right;
  const inverseLength =
    1 / Math.hypot(target.x, target.y, target.z, target.w);
  target.x *= inverseLength;
  target.y *= inverseLength;
  target.z *= inverseLength;
  target.w *= inverseLength;
}

/**
 * Plain SLERP between the two recorded orientations. An earlier version of
 * this blended in a velocity-predicted estimate when it stayed close enough
 * to this result, but that introduced a hard on/off switch: whenever the
 * predicted blend crossed the trust threshold across two consecutive
 * rendered frames, rotation snapped by up to that threshold's angle in a
 * single frame — visible as the car's orientation "teleporting" mid-drive.
 * Plain SLERP is discontinuity-free (continuous in alpha), so it stays the
 * baseline until a version of the refinement can guarantee the same.
 */
function sampleRotation(
  target: Quat,
  values: Float32Array,
  base: number,
  nextBase: number,
  alpha: number,
): void {
  slerpQuaternions(
    target,
    values[base + 4],
    values[base + 5],
    values[base + 6],
    values[base + 7],
    values[nextBase + 4],
    values[nextBase + 5],
    values[nextBase + 6],
    values[nextBase + 7],
    alpha,
  );
}

function sampleMotion(
  values: Float32Array,
  trackDescriptor: RuntimeTrack,
  time: number,
  entity: MotionEntity,
): void {
  const index = lowerFrameIndex(values, trackDescriptor, time);
  if (index < 0) {
    entity.visible = false;
    return;
  }
  const base = trackDescriptor.offset + index * MOTION_STRIDE;
  const nextIndex = Math.min(index + 1, trackDescriptor.count - 1);
  const nextBase = trackDescriptor.offset + nextIndex * MOTION_STRIDE;
  const startTime = values[base];
  const endTime = values[nextBase];
  const delta = endTime - startTime;
  const alpha =
    nextIndex === index || delta <= 0
      ? 0
      : Math.max(0, Math.min(1, (time - startTime) / delta));

  const linearX = lerp(values[base + 1], values[nextBase + 1], alpha);
  const linearY = lerp(values[base + 2], values[nextBase + 2], alpha);
  const linearZ = lerp(values[base + 3], values[nextBase + 3], alpha);
  if (delta > 0 && delta <= 0.12 && alpha > 0 && alpha < 1) {
    const alpha2 = alpha * alpha;
    const alpha3 = alpha2 * alpha;
    const h00 = 2 * alpha3 - 3 * alpha2 + 1;
    const h10 = alpha3 - 2 * alpha2 + alpha;
    const h01 = -2 * alpha3 + 3 * alpha2;
    const h11 = alpha3 - alpha2;
    const hermiteX =
      h00 * values[base + 1] +
      h10 * delta * values[base + 8] +
      h01 * values[nextBase + 1] +
      h11 * delta * values[nextBase + 8];
    const hermiteY =
      h00 * values[base + 2] +
      h10 * delta * values[base + 9] +
      h01 * values[nextBase + 2] +
      h11 * delta * values[nextBase + 9];
    const hermiteZ =
      h00 * values[base + 3] +
      h10 * delta * values[base + 10] +
      h01 * values[nextBase + 3] +
      h11 * delta * values[nextBase + 10];
    const deviation = Math.hypot(
      hermiteX - linearX,
      hermiteY - linearY,
      hermiteZ - linearZ,
    );
    const segmentLength = Math.hypot(
      values[nextBase + 1] - values[base + 1],
      values[nextBase + 2] - values[base + 2],
      values[nextBase + 3] - values[base + 3],
    );
    // A wall/floor bounce inside this gap flips the velocity direction
    // between the two recorded keyframes; that is exactly when the Hermite
    // curve's high deviation from the straight line is correct (it traces
    // the approach-and-rebound) rather than an interpolation artifact. A
    // reversal alone is common in normal play too (braking, the apex of a
    // jump), so instead of dropping the guard entirely this only widens the
    // tolerance, keeping a hard ceiling against genuine Hermite overshoot.
    const velocityDot =
      values[base + 8] * values[nextBase + 8] +
      values[base + 9] * values[nextBase + 9] +
      values[base + 10] * values[nextBase + 10];
    const deviationTolerance =
      velocityDot < 0
        ? Math.max(90, segmentLength * 1.05)
        : Math.max(30, segmentLength * 0.35);
    if (deviation <= deviationTolerance) {
      entity.position.x = hermiteX;
      entity.position.y = hermiteY;
      entity.position.z = hermiteZ;
    } else {
      entity.position.x = linearX;
      entity.position.y = linearY;
      entity.position.z = linearZ;
    }
  } else {
    entity.position.x = linearX;
    entity.position.y = linearY;
    entity.position.z = linearZ;
  }

  const flags = values[base + 15] | 0;
  const nextFlags = values[nextBase + 15] | 0;
  if ((flags & HAS_ROTATION) && (nextFlags & HAS_ROTATION)) {
    sampleRotation(entity.rotation, values, base, nextBase, alpha);
  } else if (flags & HAS_ROTATION) {
    entity.rotation.x = values[base + 4];
    entity.rotation.y = values[base + 5];
    entity.rotation.z = values[base + 6];
    entity.rotation.w = values[base + 7];
  }
  entity.velocity.x = lerp(values[base + 8], values[nextBase + 8], alpha);
  entity.velocity.y = lerp(values[base + 9], values[nextBase + 9], alpha);
  entity.velocity.z = lerp(values[base + 10], values[nextBase + 10], alpha);
  if (flags & HAS_ANGULAR_VELOCITY) {
    entity.angularVelocity.x = lerp(
      values[base + 11],
      values[nextBase + 11],
      alpha,
    );
    entity.angularVelocity.y = lerp(
      values[base + 12],
      values[nextBase + 12],
      alpha,
    );
    entity.angularVelocity.z = lerp(
      values[base + 13],
      values[nextBase + 13],
      alpha,
    );
  }
  entity.sleeping = Boolean(flags & IS_SLEEPING);
  entity.visible =
    time >= values[trackDescriptor.offset] - 0.001 &&
    time <=
      values[
        trackDescriptor.offset +
          (trackDescriptor.count - 1) * MOTION_STRIDE
      ] +
        1;
}

/**
 * Renderer-compatible adapter backed by one transferred ArrayBuffer. Sampling
 * mutates stable entity objects, so playback creates no per-frame frame/vector
 * objects and the garbage collector stays out of the hot path.
 */
export class BinaryReplayAdapter {
  readonly duration: number;
  readonly rawStartTime: number;
  readonly frameTimes: Float32Array;
  readonly playerList: BinaryPlayerInfo[];
  readonly ball: MotionEntity;
  readonly players = new Map<string, PlayerEntity>();
  readonly boostPads = new Map<number, RuntimeBoostPad>();
  private readonly values: Float32Array;
  private readonly ballTrack: RuntimeTrack;
  private readonly runtimePlayers: RuntimePlayer[];
  private readonly playerEntities: PlayerEntity[];
  private readonly playersById = new Map<string, PlayerEntity>();
  private readonly teams: Record<string, number> = {};
  private frameCursor = 0;
  private currentTimeValue = 0;
  private analysisDataset: ReplayAnalysisDataset | null = null;

  constructor(
    readonly descriptor: BinaryMotionDescriptor,
    buffer: ArrayBuffer,
  ) {
    if (
      descriptor.version !== 3 ||
      buffer.byteLength !== descriptor.floatCount * Float32Array.BYTES_PER_ELEMENT
    ) {
      throw new Error("El buffer binario del replay es incompatible.");
    }
    this.values = new Float32Array(buffer);
    this.duration = descriptor.duration;
    this.rawStartTime = descriptor.rawStartTime;
    this.frameTimes = this.values.subarray(
      descriptor.frameTimes.offset,
      descriptor.frameTimes.offset + descriptor.frameTimes.count,
    );
    this.playerList = descriptor.players.map((player) => player.info);
    this.ball = motionEntity();
    this.ballTrack = runtimeTrack(descriptor.ball);
    this.runtimePlayers = descriptor.players.map((player) => {
      const entity: PlayerEntity = {
        ...motionEntity(),
        ...player.info,
        steer: 0,
        boost: 0,
        isBoosting: false,
        isSupersonic: false,
        isKickoffReset: false,
        isVisible: false,
        isBallCam: true,
        cameraPitch: 0,
        cameraYaw: 0,
        behindView: false,
        driving: true,
        jumpActive: false,
        doubleJumpActive: false,
        dodgeActive: false,
        powerslideActive: false,
      };
      this.players.set(entity.name, entity);
      this.playersById.set(entity.id, entity);
      this.teams[entity.name] = entity.team;
      return {
        entity,
        motion: runtimeTrack(player.motion),
        flags: runtimeTrack(player.flags),
        inputs: runtimeTrack(player.inputs),
        camera: runtimeTrack(player.camera),
        look: runtimeTrack(player.look),
      };
    });
    this.playerEntities = this.runtimePlayers.map((player) => player.entity);
    // Some parsers expose only the six corner/midfield full boosts. Start
    // from the canonical Soccar layout and let every replay-provided pad
    // override its matching index so availability events remain authoritative.
    const boostPads =
      descriptor.boostPads.length >= 34
        ? descriptor.boostPads
        : Array.from(
            new Map(
              [
                ...standardSoccarBoostPads(),
                ...descriptor.boostPads,
              ].map((pad) => [pad.index, pad]),
            ).values(),
          );
    for (const pad of boostPads) {
      this.boostPads.set(pad.index, {
        isBig: pad.isBig,
        position: pad.position,
        events: pad.events,
        isAvailable: true,
        cursor: 0,
      });
    }
    this.seek(0);
  }

  get currentTime(): number {
    return this.currentTimeValue;
  }

  buildAnalysisDataset(maxPointsPerTrack = 1000): ReplayAnalysisDataset {
    if (this.analysisDataset) return this.analysisDataset;
    const packMotion = (
      descriptor: FloatTrackDescriptor,
      includeFlags?: FloatTrackDescriptor,
    ) => {
      const sourceStep = Math.max(
        1,
        Math.ceil(descriptor.count / maxPointsPerTrack),
      );
      const count = Math.ceil(descriptor.count / sourceStep);
      const stride = includeFlags ? 7 : 5;
      const packed = new Float32Array(count * stride);
      let flagIndex = 0;
      let output = 0;
      for (
        let index = 0;
        index < descriptor.count;
        index += sourceStep
      ) {
        const base = descriptor.offset + index * descriptor.stride;
        const target = output * stride;
        const time = this.values[base];
        packed[target] = time;
        packed[target + 1] = this.values[base + 1];
        // `this.values` already stores position in Three's Y-up convention
        // (it feeds `entity.position` directly in `sampleMotion`/`seek`, and
        // the 3D view renders correctly) — no axis swap needed here. The
        // previous swap silently fed the ball/car's height into the analysis
        // dataset's depth slot, collapsing every 2D map/heatmap position
        // into a narrow band near the field's vertical center (players and
        // the ball never appeared past midfield even though they did).
        packed[target + 2] = this.values[base + 2];
        packed[target + 3] = this.values[base + 3];
        packed[target + 4] = Math.hypot(
          this.values[base + 8],
          this.values[base + 9],
          this.values[base + 10],
        );
        if (includeFlags?.count) {
          while (
            flagIndex + 1 < includeFlags.count &&
            this.values[
              includeFlags.offset +
                (flagIndex + 1) * includeFlags.stride
            ] <= time
          ) {
            flagIndex += 1;
          }
          const flagBase =
            includeFlags.offset + flagIndex * includeFlags.stride;
          packed[target + 5] = this.values[flagBase + 1];
          packed[target + 6] = this.values[flagBase + 2];
        }
        output += 1;
      }
      return packed;
    };

    this.analysisDataset = {
      duration: this.duration,
      ball: packMotion(this.descriptor.ball),
      ballStride: 5,
      boostPads: Array.from(this.boostPads.entries()).map(([index, pad]) => ({
        index,
        isBig: pad.isBig,
        // Pad descriptors retain Rocket League's Z-up coordinates, while the
        // analysis dataset uses the renderer's Y-up convention.
        position: {
          x: pad.position.x,
          y: pad.position.z,
          z: pad.position.y,
        },
        events: pad.events,
      })),
      players: this.descriptor.players.map((player) => ({
        id: player.info.id,
        name: player.info.name,
        team: player.info.team,
        samples: packMotion(player.motion, player.flags),
        stride: 7,
      })),
    };
    return this.analysisDataset;
  }

  getTimelines() {
    return { ballTimeline: [], playerTimelines: {} };
  }

  seek(time: number): void {
    const resolvedTime = Math.max(0, Math.min(time, this.duration));
    this.currentTimeValue = resolvedTime;
    sampleMotion(this.values, this.ballTrack, resolvedTime, this.ball);
    for (const player of this.runtimePlayers) {
      sampleMotion(
        this.values,
        player.motion,
        resolvedTime,
        player.entity,
      );
      player.entity.isVisible = player.entity.visible;
      player.entity.isSupersonic =
        Math.hypot(
          player.entity.velocity.x,
          player.entity.velocity.y,
          player.entity.velocity.z,
        ) >= 2200;
      const flagIndex = lowerFrameIndex(
        this.values,
        player.flags,
        resolvedTime,
      );
      if (flagIndex >= 0) {
        const base = player.flags.offset + flagIndex * FLAG_STRIDE;
        player.entity.boost = this.values[base + 1];
        player.entity.isBoosting = this.values[base + 2] === 1;
        player.entity.steer = this.values[base + 3];
      }
      const inputIndex = lowerFrameIndex(
        this.values,
        player.inputs,
        resolvedTime,
      );
      if (inputIndex >= 0) {
        const base = player.inputs.offset + inputIndex * INPUT_STRIDE;
        player.entity.jumpActive = this.values[base + 1] === 1;
        player.entity.doubleJumpActive = this.values[base + 2] === 1;
        player.entity.dodgeActive = this.values[base + 3] === 1;
        player.entity.powerslideActive = this.values[base + 4] === 1;
      } else {
        player.entity.jumpActive = false;
        player.entity.doubleJumpActive = false;
        player.entity.dodgeActive = false;
        player.entity.powerslideActive = false;
      }
      const cameraIndex = lowerFrameIndex(
        this.values,
        player.camera,
        resolvedTime,
      );
      if (cameraIndex >= 0) {
        const ballCam =
          this.values[player.camera.offset + cameraIndex * CAMERA_STRIDE + 1];
        if (ballCam >= 0) player.entity.isBallCam = ballCam === 1;
      }
      const lookIndex = lowerFrameIndex(
        this.values,
        player.look,
        resolvedTime,
      );
      if (lookIndex >= 0) {
        const base = player.look.offset + lookIndex * LOOK_STRIDE;
        player.entity.cameraPitch = this.values[base + 1];
        player.entity.cameraYaw = this.values[base + 2];
        player.entity.behindView = this.values[base + 3] === 1;
        player.entity.driving = this.values[base + 4] === 1;
      }
    }
    for (const pad of this.boostPads.values()) {
      const events = pad.events;
      if (!events.length) continue;
      if (resolvedTime < events[pad.cursor]?.time) pad.cursor = 0;
      while (
        pad.cursor + 1 < events.length &&
        events[pad.cursor + 1].time <= resolvedTime
      ) {
        pad.cursor += 1;
      }
      pad.isAvailable =
        events[pad.cursor].time <= resolvedTime
          ? events[pad.cursor].available
          : true;
    }
  }

  frameIndexAt(time: number): number {
    const count = this.frameTimes.length;
    if (!count || time <= this.frameTimes[0]) return 0;
    if (time >= this.frameTimes[count - 1]) return count - 1;
    let cursor = Math.min(this.frameCursor, count - 2);
    if (
      this.frameTimes[cursor] <= time &&
      time < this.frameTimes[cursor + 1]
    ) {
      return cursor;
    }
    if (
      cursor + 2 < count &&
      this.frameTimes[cursor + 1] <= time &&
      time < this.frameTimes[cursor + 2]
    ) {
      this.frameCursor = cursor + 1;
      return this.frameCursor;
    }
    let low = 0;
    let high = count - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.frameTimes[middle] <= time) low = middle;
      else high = middle - 1;
    }
    this.frameCursor = low;
    return low;
  }

  getBall(): MotionEntity {
    return this.ball;
  }

  getPlayer(name: string): PlayerEntity | undefined {
    return this.players.get(name);
  }

  getPlayerById(id: string): PlayerEntity | undefined {
    return this.playersById.get(id);
  }

  getAllPlayers(): PlayerEntity[] {
    return this.playerEntities;
  }

  getPlayerTeams(): Record<string, number> {
    return { ...this.teams };
  }

  getGameTimeMap(): never[] {
    return [];
  }
  getCountdownEvents(): never[] {
    return [];
  }
  getPlayerStatsTimelines(): Record<string, never[]> {
    return {};
  }
  getGameEventTimeline(): never[] {
    return [];
  }
  getAdvancedStats(): null {
    return null;
  }
  getEvents(): never[] {
    return [];
  }
  getEventsInRange(): never[] {
    return [];
  }
  getTextOverlaysAt(): never[] {
    return [];
  }
  getGamePhaseAt(): null {
    return null;
  }
}

/**
 * ActorManager normally builds three object-array timeline copies. The binary
 * adapter already interpolates, so force its zero-allocation entity path.
 */
export function enableBinaryAdapterSampling(player: ReplayPlayer): void {
  const manager = player.actorManager as {
    interpolantsInitialized: boolean;
    ballTimeline: unknown[];
    playerTimelineMap: Record<string, unknown[]>;
    ballTimelineCorrected?: unknown[];
    ballTimelineFiltered?: unknown[];
    playerTimelineMapCorrected?: Record<string, unknown[]>;
    playerTimelineMapFiltered?: Record<string, unknown[]>;
  };
  manager.interpolantsInitialized = false;
  manager.ballTimeline = [];
  manager.playerTimelineMap = {};
  manager.ballTimelineCorrected = [];
  manager.ballTimelineFiltered = [];
  manager.playerTimelineMapCorrected = {};
  manager.playerTimelineMapFiltered = {};
}

export function asSubtrActorPlayer(
  adapter: BinaryReplayAdapter,
): SubtrActorPlayer {
  return adapter as unknown as SubtrActorPlayer;
}
