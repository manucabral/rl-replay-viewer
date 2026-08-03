import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Points,
  PointsMaterial,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
} from "@rlrml/player";
import type { ReplayAnalysisDataset } from "./binaryMotion";

export interface AnalysisOverlayOptions {
  ball: boolean;
  players: boolean;
  pressure: boolean;
  shots: boolean;
  averages: boolean;
  trailMode: "recent" | "focused" | "full";
  currentTime: number;
  trailWindowSeconds: number;
  focusPlayerId: string | null;
}

export interface AnalysisOverlayPlugin extends PlayerPlugin {
  setDataset: (dataset: ReplayAnalysisDataset) => void;
  setVisible: (visible: boolean) => void;
  setOptions: (options: AnalysisOverlayOptions) => void;
}

const DEFAULT_OPTIONS: AnalysisOverlayOptions = {
  ball: true,
  players: true,
  pressure: false,
  shots: true,
  averages: true,
  trailMode: "recent",
  currentTime: 0,
  trailWindowSeconds: 8,
  focusPlayerId: null,
};

function positions(
  values: Float32Array,
  stride: number,
  startTime = Number.NEGATIVE_INFINITY,
  endTime = Number.POSITIVE_INFINITY,
): Float32Array {
  let count = 0;
  for (let base = 0; base < values.length; base += stride) {
    const time = values[base];
    if (time >= startTime && time <= endTime) count += 1;
  }
  const result = new Float32Array(count * 3);
  let output = 0;
  for (let base = 0; base < values.length; base += stride) {
    const time = values[base];
    if (time < startTime || time > endTime) continue;
    result[output++] = values[base + 1];
    result[output++] = values[base + 2] + 18;
    result[output++] = values[base + 3];
  }
  return result;
}

/**
 * Static, bounded trajectory geometry. It allocates only when a replay or
 * option changes; playback itself has no analysis allocations.
 */
export function createAnalysisOverlayPlugin(
  initialDataset: ReplayAnalysisDataset,
): AnalysisOverlayPlugin {
  let dataset = initialDataset;
  let enabled = false;
  let options = DEFAULT_OPTIONS;
  let root: Group | null = null;

  const disposeRoot = (context: PlayerPluginContext) => {
    if (!root) return;
    context.scene.remove(root);
    root.traverse((object) => {
      if (object instanceof Line || object instanceof Points) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) {
          object.material.forEach((material) => material.dispose());
        } else {
          object.material.dispose();
        }
      }
    });
    root = null;
  };

  const rebuild = (context: PlayerPluginContext) => {
    disposeRoot(context);
    root = new Group();
    root.name = "replay-analysis-overlay";
    root.visible = enabled;
    const windowed = options.trailMode !== "full";
    const startTime = windowed
      ? Math.max(0, options.currentTime - options.trailWindowSeconds)
      : Number.NEGATIVE_INFINITY;
    const endTime = windowed
      ? options.currentTime + 0.25
      : Number.POSITIVE_INFINITY;

    if (options.ball && dataset.ball.length) {
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(
          positions(dataset.ball, dataset.ballStride, startTime, endTime),
          3,
        ),
      );
      root.add(
        new Line(
          geometry,
          new LineBasicMaterial({
            color: 0xf5f8ff,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
          }),
        ),
      );
    }

    if (options.players) {
      for (const track of dataset.players) {
        if (
          options.trailMode === "focused" &&
          options.focusPlayerId &&
          track.id !== options.focusPlayerId
        ) {
          continue;
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute(
          "position",
          new Float32BufferAttribute(
            positions(track.samples, track.stride, startTime, endTime),
            3,
          ),
        );
        root.add(
          new Line(
            geometry,
            new LineBasicMaterial({
              color: track.team === 1 ? 0xff7a1a : 0x26b9ff,
              transparent: true,
              opacity: options.trailMode === "full" ? 0.14 : options.trailMode === "focused" ? 0.74 : 0.46,
              depthWrite: false,
            }),
          ),
        );
      }
    }

    if (options.averages) {
      const averagePositions = new Float32Array(dataset.players.length * 3);
      dataset.players.forEach((track, index) => {
        let x = 0;
        let z = 0;
        const count = track.samples.length / track.stride;
        for (let base = 0; base < track.samples.length; base += track.stride) {
          x += track.samples[base + 1];
          z += track.samples[base + 3];
        }
        averagePositions[index * 3] = count ? x / count : 0;
        averagePositions[index * 3 + 1] = 34;
        averagePositions[index * 3 + 2] = count ? z / count : 0;
      });
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(averagePositions, 3),
      );
      root.add(
        new Points(
          geometry,
          new PointsMaterial({
            color: 0xc6ff3f,
            size: 92,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.88,
            depthWrite: false,
          }),
        ),
      );
    }

    if (options.pressure && dataset.ball.length) {
      const pressure: number[] = [];
      const ballStride = dataset.ballStride;
      for (
        let ballBase = 0;
        ballBase < dataset.ball.length;
        ballBase += ballStride * 4
      ) {
        const time = dataset.ball[ballBase];
        const bx = dataset.ball[ballBase + 1];
        const bz = dataset.ball[ballBase + 3];
        let nearby = 0;
        for (const track of dataset.players) {
          let closestBase = 0;
          let closestDelta = Number.POSITIVE_INFINITY;
          for (
            let base = 0;
            base < track.samples.length;
            base += track.stride
          ) {
            const delta = Math.abs(track.samples[base] - time);
            if (delta > closestDelta) break;
            closestDelta = delta;
            closestBase = base;
          }
          if (
            Math.hypot(
              track.samples[closestBase + 1] - bx,
              track.samples[closestBase + 3] - bz,
            ) < 1650
          ) {
            nearby += 1;
          }
        }
        if (nearby >= 2) pressure.push(bx, 24, bz);
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(pressure, 3),
      );
      root.add(
        new Points(
          geometry,
          new PointsMaterial({
            color: new Color(0xff465d),
            size: 155,
            transparent: true,
            opacity: 0.18,
            depthWrite: false,
          }),
        ),
      );
    }

    if (options.shots && context.player.replay) {
      const shotPositions: number[] = [];
      for (const event of context.player.replay.timelineEvents) {
        if (event.kind !== "shot") continue;
        let closestBase = 0;
        let closestDelta = Number.POSITIVE_INFINITY;
        for (
          let base = 0;
          base < dataset.ball.length;
          base += dataset.ballStride
        ) {
          const delta = Math.abs(dataset.ball[base] - event.time);
          if (delta > closestDelta) break;
          closestDelta = delta;
          closestBase = base;
        }
        shotPositions.push(
          dataset.ball[closestBase + 1],
          dataset.ball[closestBase + 2],
          dataset.ball[closestBase + 3],
        );
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(shotPositions, 3),
      );
      root.add(
        new Points(
          geometry,
          new PointsMaterial({
            color: 0xffc400,
            size: 125,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
          }),
        ),
      );
    }
    context.scene.add(root);
  };

  let context: PlayerPluginContext | null = null;
  return {
    id: "analysis-overlay",
    setup(nextContext) {
      context = nextContext;
      rebuild(nextContext);
    },
    setDataset(nextDataset) {
      dataset = nextDataset;
      if (context) rebuild(context);
    },
    setVisible(nextVisible) {
      enabled = nextVisible;
      if (root) root.visible = enabled;
    },
    setOptions(nextOptions) {
      options = nextOptions;
      if (context) rebuild(context);
    },
    teardown(teardownContext) {
      disposeRoot(teardownContext);
      context = null;
    },
  };
}
