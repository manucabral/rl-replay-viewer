import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerPluginStateContext,
  PlayerRenderContext,
  ReplayModel,
} from "@rlrml/player";
import type { ReplayContact } from "./contactAnalysis";

type BoostPadEntity = {
  isBig: boolean;
  isAvailable: boolean;
  position: { x: number; y: number };
};

type SoundName =
  | "impactSoft"
  | "impactMedium"
  | "impactHard"
  | "impactDodge"
  | "demo"
  | "goal"
  | "padSmall"
  | "padBig"
  | "jump"
  | "doubleJump"
  | "dodge"
  | "wavedash";

interface SoundPool {
  items: HTMLAudioElement[];
  cursor: number;
  baseVolume: number;
}

interface SourcePosition {
  x: number;
  y: number;
  z: number;
}

interface CarAudioState {
  airborne: boolean;
  jump: boolean;
  doubleJump: boolean;
  dodge: boolean;
  pendingWavedashAt: number;
  // Whether a first jump has actually sounded during the current airborne
  // phase. Some replays surface the double-jump/dodge flag without ever
  // reporting the initial jump edge (a dropped sample), which used to play
  // the double-jump sound — late — for what was really just a normal jump.
  hasJumpedThisAirtime: boolean;
}

export type NativeMechanicSound =
  | "jump"
  | "doubleJump"
  | "dodge"
  | "wavedash";

export function resolveNativeMechanicSounds(
  previous: CarAudioState,
  current: { jump: boolean; doubleJump: boolean; dodge: boolean; y: number },
  time: number,
): NativeMechanicSound[] {
  const sounds: NativeMechanicSound[] = [];
  const landed = previous.airborne && current.y <= 65;
  const wasAirborne = previous.airborne || current.y > 65;
  const jumpEdge = current.jump && !previous.jump;
  const doubleJumpEdge =
    current.doubleJump && !previous.doubleJump && !current.dodge;
  const dodgeEdge = current.dodge && !previous.dodge;

  if (jumpEdge) {
    sounds.push("jump");
    previous.hasJumpedThisAirtime = true;
  }
  // A double-jump/dodge only makes sense as a second input in the air, and
  // only once a first jump has actually sounded — otherwise fall back to the
  // plain jump sound instead of playing "double jump" for what is really a
  // single, normal jump.
  if (doubleJumpEdge && wasAirborne) {
    if (previous.hasJumpedThisAirtime) {
      sounds.push("doubleJump");
    } else {
      sounds.push("jump");
      previous.hasJumpedThisAirtime = true;
    }
  }
  if (dodgeEdge && wasAirborne) {
    if (previous.hasJumpedThisAirtime) {
      sounds.push("dodge");
    } else {
      sounds.push("jump");
      previous.hasJumpedThisAirtime = true;
    }
    if (current.y < 155) previous.pendingWavedashAt = time;
  }
  if (
    landed &&
    time - previous.pendingWavedashAt >= 0 &&
    time - previous.pendingWavedashAt <= 0.48
  ) {
    sounds.push("wavedash");
    previous.pendingWavedashAt = -Infinity;
  }
  previous.airborne = landed
    ? false
    : previous.airborne || jumpEdge || current.y > 65;
  if (landed) previous.hasJumpedThisAirtime = false;
  previous.jump = current.jump;
  previous.doubleJump = current.doubleJump;
  previous.dodge = current.dodge;
  return sounds;
}

type CameraAudioMode = "follow" | "orbit" | "ballOrbit" | "free";

interface CameraPluginLike {
  id: string;
  getMode: () => CameraAudioMode;
}

export interface ReplayAudioPlugin extends PlayerPlugin {
  setEnabled: (enabled: boolean) => void;
  setReplayData: (replay: ReplayModel, contacts: ReplayContact[]) => void;
}

const AUDIO_ROOT = "audio/rocket-league/";
const POOL_SIZE = 3;

export function replayAudioDistanceGain(
  mode: CameraAudioMode,
  distance: number,
  followedSource = false,
) {
  if (mode === "follow" && followedSource) return 1;
  const scale =
    mode === "follow"
      ? 1500
      : mode === "free"
        ? 2300
        : mode === "ballOrbit"
          ? 3300
          : 4300;
  const maximum =
    mode === "follow" ? 0.34 : mode === "free" ? 0.78 : 0.66;
  return maximum / (1 + (Math.max(0, distance) / scale) ** 2);
}

function resolveAssetUrl(path: string, base: string | URL | undefined): string {
  const root = new URL(String(base ?? "/"), window.location.href);
  const normalized = root.href.endsWith("/") ? root.href : `${root.href}/`;
  return new URL(path, normalized).href;
}

function lowerBound(items: Array<{ time: number }>, time: number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (items[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function safePlay(audio: HTMLAudioElement) {
  const result = audio.play();
  if (result) void result.catch(() => {});
}

export function setReplayLoopState(
  audio: HTMLAudioElement | null,
  active: boolean,
  volume: number,
  rate: number,
) {
  if (!audio) return;
  audio.volume = Math.min(1, Math.max(0, volume));
  audio.playbackRate = Math.min(2, Math.max(0.5, rate));
  if (active) {
    if (audio.paused) safePlay(audio);
  } else {
    if (!audio.paused) audio.pause();
    if (audio.currentTime !== 0) audio.currentTime = 0;
  }
}

/**
 * Lightweight replay audio: two reusable loops and fixed-size one-shot pools.
 * No audio nodes or objects are allocated in the render loop.
 */
export function createReplayAudioPlugin(
  initialReplay: ReplayModel,
  initialContacts: ReplayContact[],
): ReplayAudioPlugin {
  let enabled = true;
  let replay = initialReplay;
  let contacts = [...initialContacts].sort((a, b) => a.time - b.time);
  let lastTime = Number.NaN;
  let nextTimelineEvent = 0;
  let nextContact = 0;
  let lastImpactAt = -Infinity;
  let boostLoops: HTMLAudioElement[] = [];
  let ballLoop: HTMLAudioElement | null = null;
  let pools = new Map<SoundName, SoundPool>();
  let cameraPlugin: CameraPluginLike | null = null;
  const padStates = new Map<BoostPadEntity, boolean>();
  const carStates = new Map<string, CarAudioState>();

  const stopLoops = () => {
    for (const loop of boostLoops) {
      loop.pause();
      loop.currentTime = 0;
    }
    ballLoop?.pause();
    if (ballLoop) ballLoop.currentTime = 0;
  };

  const resetCursors = (time: number) => {
    nextTimelineEvent = lowerBound(replay.timelineEvents, time);
    nextContact = lowerBound(contacts, time);
    lastTime = time;
  };

  const playOneShot = (name: SoundName, rate: number, gain = 1) => {
    if (!enabled || gain < 0.025) return;
    const pool = pools.get(name);
    if (!pool?.items.length) return;
    const audio = pool.items[pool.cursor];
    pool.cursor = (pool.cursor + 1) % pool.items.length;
    audio.pause();
    audio.currentTime = 0;
    audio.playbackRate = Math.min(2, Math.max(0.5, rate));
    audio.volume = Math.min(1, pool.baseVolume * gain);
    safePlay(audio);
  };

  const setupAudio = (context: PlayerPluginContext) => {
    if (typeof Audio === "undefined") return;
    const source = (name: string) =>
      resolveAssetUrl(`${AUDIO_ROOT}${name}.ogg`, context.options.assetBase);
    const loop = (name: string, volume: number) => {
      const audio = new Audio(source(name));
      audio.loop = true;
      audio.preload = "auto";
      audio.volume = volume;
      return audio;
    };
    const pool = (name: string, volume: number): SoundPool => ({
      cursor: 0,
      baseVolume: volume,
      items: Array.from({ length: POOL_SIZE }, () => {
        const audio = new Audio(source(name));
        audio.preload = "auto";
        audio.volume = volume;
        return audio;
      }),
    });

    boostLoops = [
      loop("boost-standard", 0.16),
      loop("boost-standard", 0.16),
    ];
    ballLoop = loop("ball-roll", 0.065);
    pools = new Map<SoundName, SoundPool>([
      ["impactSoft", pool("ball-impact", 0.13)],
      ["impactMedium", pool("ball-impact", 0.2)],
      ["impactHard", pool("ball-impact", 0.3)],
      ["impactDodge", pool("ball-impact", 0.34)],
      ["demo", pool("demo", 0.3)],
      ["goal", pool("goal", 0.32)],
      ["padSmall", pool("pad-small", 0.13)],
      ["padBig", pool("pad-big", 0.2)],
      ["jump", pool("jump", 0.16)],
      ["doubleJump", pool("double-jump", 0.18)],
      ["dodge", pool("double-jump", 0.21)],
      ["wavedash", pool("jump", 0.18)],
    ]);
  };

  const cameraMode = (context: PlayerRenderContext): CameraAudioMode =>
    cameraPlugin?.getMode() ??
    (context.state.cameraViewMode === "follow" ? "follow" : "free");

  const sourceGain = (
    context: PlayerRenderContext,
    position: SourcePosition,
    playerId?: string | null,
  ) => {
    const mode = cameraMode(context);
    const followedSource =
      mode === "follow" &&
      Boolean(playerId) &&
      playerId === context.state.attachedPlayerId;
    const camera = context.camera.position;
    const distance = Math.hypot(
      camera.x - position.x,
      camera.y - position.y,
      camera.z - position.z,
    );
    return replayAudioDistanceGain(mode, distance, followedSource);
  };

  const carPosition = (car: PlayerRenderContext["cars"][number]) => ({
    x: car.position.x,
    y: car.position.y,
    z: car.position.z,
  });

  const updateJumpSounds = (context: PlayerRenderContext, rate: number) => {
    const time = context.currentTime;
    for (const car of context.cars) {
      const native = context.player.adapter.getPlayerById(car.id) as
        | {
            jumpActive?: boolean;
            doubleJumpActive?: boolean;
            dodgeActive?: boolean;
          }
        | undefined;
      const jumpActive = Boolean(native?.jumpActive);
      const doubleJumpActive = Boolean(native?.doubleJumpActive);
      const dodgeActive = Boolean(native?.dodgeActive);
      const previous = carStates.get(car.id);
      const y = car.position.y;
      if (!previous) {
        carStates.set(car.id, {
          airborne: y > 65,
          jump: jumpActive,
          doubleJump: doubleJumpActive,
          dodge: dodgeActive,
          pendingWavedashAt: -Infinity,
          hasJumpedThisAirtime: false,
        });
        continue;
      }

      const gain = sourceGain(context, carPosition(car), car.id);
      for (const sound of resolveNativeMechanicSounds(
        previous,
        {
          jump: jumpActive,
          doubleJump: doubleJumpActive,
          dodge: dodgeActive,
          y,
        },
        time,
      )) {
        playOneShot(sound, rate, gain);
      }
    }
  };

  const update = (context: PlayerRenderContext) => {
    const time = context.currentTime;
    const rate = context.state.speed;
    if (!enabled || !context.state.playing) {
      stopLoops();
      resetCursors(time);
      return;
    }

    const expectedStep = Math.max(0.08, 0.12 * rate);
    if (
      !Number.isFinite(lastTime) ||
      time < lastTime ||
      time - lastTime > expectedStep
    ) {
      stopLoops();
      resetCursors(time);
      padStates.clear();
      carStates.clear();
      return;
    }

    while (
      nextTimelineEvent < replay.timelineEvents.length &&
      replay.timelineEvents[nextTimelineEvent].time <= time
    ) {
      const event = replay.timelineEvents[nextTimelineEvent];
      if (event.time > lastTime) {
        const position = event.location ?? context.ball.position;
        const gain = sourceGain(
          context,
          position,
          event.playerId,
        );
        if (event.kind === "goal") {
          // Goals remain audible as a match-level cue, but do not overpower a
          // distant orbit/free camera.
          playOneShot("goal", rate, Math.max(0.28, gain));
        } else if (event.kind === "demo") {
          playOneShot("demo", rate, gain);
        }
      }
      nextTimelineEvent += 1;
    }

    while (nextContact < contacts.length && contacts[nextContact].time <= time) {
      const contact = contacts[nextContact];
      if (
        contact.time > lastTime &&
        contact.time - lastImpactAt >= 0.13 &&
        contact.confidence >= 0.72
      ) {
        const intensity =
          contact.intensity ?? (contact.dodgeContact ? "dodge" : "medium");
        const impactSound: SoundName =
          intensity === "dodge"
            ? "impactDodge"
            : intensity === "hard"
              ? "impactHard"
              : intensity === "medium"
                ? "impactMedium"
                : "impactSoft";
        const intensityGain =
          intensity === "soft"
            ? 0.65
            : intensity === "medium"
              ? 0.82
              : 1;
        playOneShot(
          impactSound,
          rate,
          intensityGain * sourceGain(
            context,
            { x: contact.position.x, y: 95, z: contact.position.z },
            contact.playerId,
          ),
        );
        lastImpactAt = contact.time;
      }
      nextContact += 1;
    }

    const boostPads = context.player.adapter.boostPads as Map<
      number,
      BoostPadEntity
    >;
    for (const pad of boostPads.values()) {
      const previous = padStates.get(pad);
      if (previous === true && !pad.isAvailable) {
        const position = { x: pad.position.x, y: 18, z: pad.position.y };
        let closestPlayerId: string | null = null;
        let closestDistance = Number.POSITIVE_INFINITY;
        for (const car of context.cars) {
          const distance = Math.hypot(
            car.position.x - position.x,
            car.position.z - position.z,
          );
          if (distance < closestDistance) {
            closestDistance = distance;
            closestPlayerId = car.id;
          }
        }
        playOneShot(
          pad.isBig ? "padBig" : "padSmall",
          rate,
          sourceGain(context, position, closestPlayerId),
        );
      }
      padStates.set(pad, pad.isAvailable);
    }

    updateJumpSounds(context, rate);

    const mode = cameraMode(context);
    const boostGains: number[] = [];
    for (const car of context.cars) {
      if (!car.visible || !car.isBoosting || car.boost <= 0) continue;
      if (mode === "follow" && context.state.attachedPlayerId) {
        if (car.id === context.state.attachedPlayerId) {
          boostGains.push(1);
          break;
        }
        continue;
      }
      boostGains.push(sourceGain(context, carPosition(car), car.id));
    }
    boostGains.sort((left, right) => right - left);
    const audibleSources = mode === "follow" ? 1 : 2;
    for (let index = 0; index < boostLoops.length; index += 1) {
      const gain = index < audibleSources ? (boostGains[index] ?? 0) : 0;
      setReplayLoopState(
        boostLoops[index],
        gain > 0.035,
        gain * 0.16,
        rate,
      );
    }

    const horizontalBallSpeed = Math.hypot(
      context.ball.velocity.x,
      context.ball.velocity.z,
    );
    const rollAmount =
      context.ball.visible && context.ball.position.y < 150
        ? Math.min(1, Math.max(0, (horizontalBallSpeed - 120) / 1700))
        : 0;
    const ballGain = sourceGain(context, context.ball.position);
    setReplayLoopState(
      ballLoop,
      rollAmount * ballGain > 0.035,
      rollAmount * ballGain * 0.07,
      rate,
    );
    lastTime = time;
  };

  return {
    id: "replay-audio",
    setup(context) {
      setupAudio(context);
      cameraPlugin = (context.player
        .getPlugins()
        .find((plugin) => plugin.id === "camera") ??
        null) as CameraPluginLike | null;
      resetCursors(0);
      context.container.dataset.replayAudio = "original-banks";
    },
    onStateChange(context: PlayerPluginStateContext) {
      if (!context.state.playing) stopLoops();
    },
    beforeRender: update,
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      if (!enabled) stopLoops();
    },
    setReplayData(nextReplay, nextContacts) {
      replay = nextReplay;
      contacts = [...nextContacts].sort((a, b) => a.time - b.time);
      padStates.clear();
      carStates.clear();
      resetCursors(0);
      stopLoops();
    },
    teardown(context) {
      stopLoops();
      for (const audio of [
        ...boostLoops,
        ballLoop,
        ...Array.from(pools.values()).flatMap((pool) => pool.items),
      ]) {
        if (!audio) continue;
        audio.removeAttribute("src");
        audio.load();
      }
      boostLoops = [];
      ballLoop = null;
      pools.clear();
      padStates.clear();
      carStates.clear();
      cameraPlugin = null;
      delete context.container.dataset.replayAudio;
    },
  };
}
