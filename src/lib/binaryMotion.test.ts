import { describe, expect, it } from "vitest";
import type { RawReplayFramesData, SubtrActorPlayer } from "@rlrml/player";
import { BinaryReplayAdapter, packBinaryMotion } from "./binaryMotion";

const rawMeta = {
  team_zero: [],
  team_one: [],
  game_type: { game_type: "Unknown" },
  season: null,
  all_headers: [],
} as unknown as RawReplayFramesData["meta"];

function keyframe(
  time: number,
  x: number,
  rotationZ = 0,
  rotationW = 1,
) {
  return {
    time,
    frame: time,
    position: { x, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: rotationZ, w: rotationW },
    velocity: { x: 10, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 1 },
    sleeping: false,
  };
}

function packedReplay(withRecordedLook = false) {
  const playerInfo = {
    id: "p1",
    name: "Player",
    team: 0,
    carName: "Octane",
    hitboxType: "Octane",
    cameraSettings: null,
  };
  const adapter = {
    duration: 1,
    rawStartTime: 100,
    frameTimes: [0, 1],
    playerList: [playerInfo],
    getTimelines: () => ({
      ballTimeline: [keyframe(0, 0), keyframe(1, 10)],
      playerTimelines: {
        Player: [
          keyframe(0, 0),
          keyframe(1, 10, Math.SQRT1_2, Math.SQRT1_2),
        ],
      },
    }),
    _playerFlags: {
      Player: [
        {
          time: 0,
          boost: 80,
          isBoosting: true,
          present: true,
          steer: 0.5,
        },
      ],
    },
    _playerCameraEvents: {
      Player: [{ time: 0, ballCam: false }],
    },
    boostPads: new Map(),
  } as unknown as SubtrActorPlayer;
  const raw = withRecordedLook
    ? ({
        frame_data: {
          metadata_frames: [{ time: 100 }, { time: 101 }],
          players: [
            [
              "p1",
              {
                frames: [
                  {
                    Data: {
                      camera: { pitch: 16, yaw: 32 },
                      jump_active: false,
                      double_jump_active: false,
                      dodge_active: false,
                      powerslide_active: false,
                    },
                  },
                  {
                    Data: {
                      camera: { pitch: 0, yaw: 0 },
                      jump_active: true,
                      double_jump_active: true,
                      dodge_active: true,
                      powerslide_active: true,
                    },
                  },
                ],
              },
            ],
          ],
        },
        player_camera_events: [
          [
            "p1",
            [
              {
                frame: 0,
                ball_cam_active: false,
                behind_view_active: true,
                driving: true,
              },
            ],
          ],
        ],
      } as unknown as RawReplayFramesData)
    : undefined;
  return packBinaryMotion(adapter, rawMeta, 0, raw);
}

describe("binary motion buffer", () => {
  it("packs every motion sample into one compact Float32 buffer", () => {
    const packed = packedReplay();
    expect(packed.buffer.byteLength).toBe(
      packed.descriptor.floatCount * Float32Array.BYTES_PER_ELEMENT,
    );
    expect(packed.descriptor.ball.count).toBe(2);
    expect(packed.descriptor.players[0].motion.count).toBe(2);
    expect(JSON.stringify(packed.descriptor)).not.toContain('"position"');
  });

  it("interpolates in place and reuses entity references", () => {
    const packed = packedReplay();
    const adapter = new BinaryReplayAdapter(
      packed.descriptor,
      packed.buffer,
    );
    const players = adapter.getAllPlayers();
    const position = players[0].position;

    adapter.seek(0.5);
    expect(adapter.ball.position.x).toBeCloseTo(5);
    expect(players[0].position.x).toBeCloseTo(5);
    expect(players[0].rotation.z).toBeGreaterThan(0.35);
    expect(players[0]).toMatchObject({
      boost: 80,
      isBoosting: true,
      steer: 0.5,
      isBallCam: false,
    });
    expect(adapter.getAllPlayers()).toBe(players);
    expect(adapter.getAllPlayers()[0].position).toBe(position);
    expect(adapter.frameIndexAt(0.75)).toBe(0);
  });

  it("preserves recorded camera look and rear-view channels", () => {
    const packed = packedReplay(true);
    expect(packed.descriptor.players[0].look.count).toBe(2);
    const adapter = new BinaryReplayAdapter(
      packed.descriptor,
      packed.buffer,
    );
    adapter.seek(0);
    const player = adapter.getAllPlayers()[0];
    expect(player.cameraPitch).toBeCloseTo(Math.PI / 8);
    expect(player.cameraYaw).toBeCloseTo(Math.PI / 4);
    expect(player.behindView).toBe(true);
    expect(player.driving).toBe(true);
    expect(packed.descriptor.version).toBe(3);
    expect(packed.descriptor.players[0].inputs.count).toBe(2);
    adapter.seek(1);
    expect(player).toMatchObject({
      jumpActive: true,
      doubleJumpActive: true,
      dodgeActive: true,
      powerslideActive: true,
    });
  });

  it("exposes boost pad positions and live state to tactical analysis", () => {
    const packed = packedReplay();
    packed.descriptor.boostPads.push({
      index: 7,
      isBig: false,
      position: { x: 100, y: -200, z: 0 },
      events: [
        { time: 0, available: true },
        { time: 0.5, available: false },
      ],
    });
    const dataset = new BinaryReplayAdapter(
      packed.descriptor,
      packed.buffer,
    ).buildAnalysisDataset();

    expect(dataset.boostPads).toHaveLength(34);
    expect(dataset.boostPads?.find((pad) => pad.index === 7)).toEqual({
      index: 7,
      isBig: false,
      position: { x: 100, y: 0, z: -200 },
      events: [
        { time: 0, available: true },
        { time: 0.5, available: false },
      ],
    });
  });

  it("restores the complete Soccar pad layout when replay metadata omits it", () => {
    const packed = packedReplay();
    expect(packed.descriptor.boostPads).toHaveLength(0);

    const adapter = new BinaryReplayAdapter(
      packed.descriptor,
      packed.buffer,
    );
    const pads = adapter.buildAnalysisDataset().boostPads ?? [];

    expect(adapter.boostPads.size).toBe(34);
    expect(pads).toHaveLength(34);
    expect(pads.filter((pad) => pad.isBig)).toHaveLength(6);
    expect(pads.filter((pad) => !pad.isBig)).toHaveLength(28);
  });
});
