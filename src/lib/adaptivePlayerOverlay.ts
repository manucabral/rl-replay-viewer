import { Vector3 } from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import type { LodLevel } from "./automaticLod";

export interface AdaptivePlayerOverlayPlugin extends PlayerPlugin {
  setLevel: (level: LodLevel) => void;
  setEnabled: (enabled: boolean) => void;
}

interface PlayerElements {
  root: HTMLDivElement;
}

const UPDATE_INTERVAL: Record<LodLevel, number> = {
  high: 1000 / 15,
  medium: 1000 / 12,
  low: 1000 / 8,
  extreme: 1000 / 6,
};
const BOOST_UPDATE_INTERVAL = 1000 / 20;

const MAX_DISTANCE: Record<LodLevel, number> = {
  high: 7200,
  medium: 5800,
  low: 4400,
  extreme: 3200,
};

/**
 * Projects lightweight DOM nametags at an adaptive rate and shares that same
 * sampling pass with the followed-player boost HUD.
 */
export function createAdaptivePlayerOverlayPlugin(): AdaptivePlayerOverlayPlugin {
  let level: LodLevel = "high";
  let overlay: HTMLDivElement | null = null;
  let followedHud: HTMLDivElement | null = null;
  let followedValue: HTMLElement | null = null;
  let followedName: HTMLSpanElement | null = null;
  let lastUpdateAt = Number.NEGATIVE_INFINITY;
  let lastBoostUpdateAt = Number.NEGATIVE_INFINITY;
  let enabled = true;
  const elements = new Map<string, PlayerElements>();
  const worldPosition = new Vector3();
  const projected = new Vector3();

  const setup = (context: PlayerPluginContext) => {
    overlay = document.createElement("div");
    overlay.className = "adaptive-player-overlay";

    for (const player of context.player.adapter.playerList) {
      const root = document.createElement("div");
      root.className = `adaptive-name-tag ${
        player.team === 1 ? "is-orange" : "is-blue"
      }`;
      root.hidden = true;
      root.textContent = player.name;
      overlay.append(root);
      elements.set(player.id, { root });
    }

    followedHud = document.createElement("div");
    followedHud.className = "followed-boost-hud";
    followedHud.hidden = true;
    followedHud.setAttribute("role", "meter");
    followedHud.setAttribute("aria-valuemin", "0");
    followedHud.setAttribute("aria-valuemax", "100");
    const ring = document.createElement("div");
    ring.className = "followed-boost-hud__ring";
    followedValue = document.createElement("strong");
    ring.append(followedValue);
    const meta = document.createElement("div");
    const caption = document.createElement("small");
    caption.textContent = "BOOST";
    followedName = document.createElement("span");
    meta.append(caption, followedName);
    followedHud.append(ring, meta);
    overlay.append(followedHud);
    context.container.append(overlay);
  };

  const hideAll = () => {
    for (const item of elements.values()) item.root.hidden = true;
  };

  const update = (context: PlayerRenderContext) => {
    if (!enabled) return;
    const now = performance.now();
    const updateTags = now - lastUpdateAt >= UPDATE_INTERVAL[level];
    const updateBoost = now - lastBoostUpdateAt >= BOOST_UPDATE_INTERVAL;
    if (!updateTags && !updateBoost) return;
    if (updateTags) lastUpdateAt = now;
    if (updateBoost) lastBoostUpdateAt = now;

    const width = context.container.clientWidth || 1;
    const height = context.container.clientHeight || 1;
    const followedId =
      context.state.cameraViewMode === "follow"
        ? context.state.attachedPlayerId
        : null;
    let followedFound = false;

    for (const car of context.cars) {
      const item = elements.get(car.id);
      if (!item) continue;

      if (car.id === followedId) {
        item.root.hidden = true;
        followedFound = true;
        if (!updateBoost) continue;
        const boost = Math.round(Math.max(0, Math.min(100, car.boost)));
        if (followedHud && followedValue && followedName) {
          followedHud.hidden = false;
          followedHud.classList.toggle("is-orange", car.team === 1);
          followedHud.classList.toggle("is-low", boost > 0 && boost <= 20);
          followedHud.classList.toggle("is-empty", boost === 0);
          followedHud.style.setProperty("--boost-level", `${boost}%`);
          followedValue.textContent = String(boost);
          followedName.textContent = car.name;
          followedHud.setAttribute("aria-valuenow", String(boost));
          followedHud.setAttribute("aria-valuetext", `${boost} boost`);
          followedHud.setAttribute(
            "aria-label",
            `${car.name}, ${boost} de boost`,
          );
        }
        continue;
      }

      if (!updateTags) continue;
      if (!car.visible || !car.object3d) {
        item.root.hidden = true;
        continue;
      }
      car.object3d.getWorldPosition(worldPosition);
      const distance = context.camera.position.distanceTo(worldPosition);
      if (distance > MAX_DISTANCE[level]) {
        item.root.hidden = true;
        continue;
      }

      worldPosition.y += 165;
      projected.copy(worldPosition).project(context.camera);
      const inView =
        projected.z >= -1 &&
        projected.z <= 1 &&
        projected.x >= -1.12 &&
        projected.x <= 1.12 &&
        projected.y >= -1.12 &&
        projected.y <= 1.12;
      if (!inView) {
        item.root.hidden = true;
        continue;
      }

      const x = (projected.x + 1) * 0.5 * width;
      const y = (1 - projected.y) * 0.5 * height;
      item.root.hidden = false;
      item.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(
        1,
      )}px, 0) translate(-50%, -100%)`;
    }

    if (updateBoost && !followedFound && followedHud) followedHud.hidden = true;
  };

  return {
    id: "adaptive-player-overlay",
    setup,
    onStateChange(context) {
      lastUpdateAt = Number.NEGATIVE_INFINITY;
      lastBoostUpdateAt = Number.NEGATIVE_INFINITY;
      if (
        context.state.cameraViewMode !== "follow" ||
        !context.state.attachedPlayerId
      ) {
        if (followedHud) followedHud.hidden = true;
      }
    },
    beforeRender: update,
    setLevel(nextLevel) {
      level = nextLevel;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
      lastBoostUpdateAt = Number.NEGATIVE_INFINITY;
    },
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      if (overlay) overlay.hidden = !enabled;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
    },
    teardown() {
      hideAll();
      overlay?.remove();
      overlay = null;
      followedHud = null;
      followedValue = null;
      followedName = null;
      elements.clear();
    },
  };
}
