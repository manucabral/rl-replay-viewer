import {
  AdditiveBlending,
  ConeGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import type { LodLevel } from "./automaticLod";
import { BLOOM_LAYER } from "./postProcessing";

export interface CulledBoostTrailsPlugin extends PlayerPlugin {
  setLevel: (level: LodLevel) => void;
  setEnabled: (enabled: boolean) => void;
}

const MAX_DISTANCE: Record<LodLevel, number> = {
  high: 6500,
  medium: 5000,
  low: 3600,
  extreme: 2600,
};
const hiddenMatrix = new Matrix4().makeScale(0.0001, 0.0001, 0.0001);
const ROCKET_LEAGUE_BOOST_TEXTURE =
  "/boost/rocket-league-particle-sheet.png";

/**
 * Two instanced flame layers replace the engine's 200-particle trail per car.
 * They use Rocket League's own static particle sheet without reproducing its
 * proprietary Cascade particle animation.
 */
export function createCulledBoostTrailsPlugin(): CulledBoostTrailsPlugin {
  let level: LodLevel = "high";
  let outer: InstancedMesh | null = null;
  let core: InstancedMesh | null = null;
  let boostTexture: Texture | null = null;
  let enabled = true;
  const instances = new Map<string, number>();
  let visibleInstances = new Set<number>();
  const projected = new Vector3();
  const worldPosition = new Vector3();
  const localOffset = new Matrix4().makeTranslation(-76, 0, 0);
  const outerMatrix = new Matrix4();
  const coreMatrix = new Matrix4();
  const coreScale = new Matrix4().makeScale(0.62, 0.62, 0.62);

  const setup = (context: PlayerPluginContext) => {
    const count = Math.max(1, context.player.adapter.playerList.length);
    context.player.adapter.playerList.forEach((player, index) => {
      instances.set(player.id, index);
    });
    const outerGeometry = new ConeGeometry(17, 92, 7, 1, true).rotateZ(
      Math.PI / 2,
    );
    const coreGeometry = new ConeGeometry(8, 62, 6, 1, true).rotateZ(
      Math.PI / 2,
    );
    boostTexture = new TextureLoader().load(ROCKET_LEAGUE_BOOST_TEXTURE);
    boostTexture.name = "rocket-league-standard-boost-static";
    outer = new InstancedMesh(
      outerGeometry,
      new MeshBasicMaterial({
        color: 0xffc400,
        map: boostTexture,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
      count,
    );
    core = new InstancedMesh(
      coreGeometry,
      new MeshBasicMaterial({
        color: 0xffffc2,
        map: boostTexture,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
      count,
    );
    outer.name = "culled-boost-trails-outer";
    core.name = "culled-boost-trails-core";
    outer.instanceMatrix.setUsage(DynamicDrawUsage);
    core.instanceMatrix.setUsage(DynamicDrawUsage);
    outer.frustumCulled = false;
    core.frustumCulled = false;
    outer.layers.enable(BLOOM_LAYER);
    core.layers.enable(BLOOM_LAYER);
    for (let index = 0; index < count; index += 1) {
      outer.setMatrixAt(index, hiddenMatrix);
      core.setMatrixAt(index, hiddenMatrix);
    }
    outer.instanceMatrix.needsUpdate = true;
    core.instanceMatrix.needsUpdate = true;
    context.scene.add(outer, core);
  };

  const update = (context: PlayerRenderContext) => {
    if (!outer || !core) return;
    if (!enabled) {
      outer.visible = false;
      core.visible = false;
      return;
    }
    const nextVisible = new Set<number>();
    let matricesChanged = false;
    for (const car of context.cars) {
      const index = instances.get(car.id);
      if (index === undefined) continue;
      let visible = car.visible && car.isBoosting && Boolean(car.object3d);
      if (visible && car.object3d) {
        car.object3d.getWorldPosition(worldPosition);
        projected.copy(worldPosition).project(context.camera);
        visible =
          context.camera.position.distanceTo(worldPosition) <=
            MAX_DISTANCE[level] &&
          projected.z >= -1 &&
          projected.z <= 1 &&
          projected.x >= -1.15 &&
          projected.x <= 1.15 &&
          projected.y >= -1.2 &&
          projected.y <= 1.2;
      }
      if (!visible || !car.object3d) {
        if (visibleInstances.has(index)) {
          outer.setMatrixAt(index, hiddenMatrix);
          core.setMatrixAt(index, hiddenMatrix);
          matricesChanged = true;
        }
        continue;
      }
      car.object3d.updateWorldMatrix(true, false);
      outerMatrix.multiplyMatrices(car.object3d.matrixWorld, localOffset);
      coreMatrix.multiplyMatrices(outerMatrix, coreScale);
      outer.setMatrixAt(index, outerMatrix);
      core.setMatrixAt(index, coreMatrix);
      nextVisible.add(index);
      matricesChanged = true;
    }
    visibleInstances = nextVisible;
    outer.visible = nextVisible.size > 0;
    core.visible = nextVisible.size > 0;
    if (matricesChanged) {
      outer.instanceMatrix.needsUpdate = true;
      core.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    id: "culled-boost-trails",
    setup,
    beforeRender: update,
    setLevel(nextLevel) {
      level = nextLevel;
    },
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      if (!enabled) {
        if (outer) outer.visible = false;
        if (core) core.visible = false;
      }
    },
    teardown(context) {
      for (const mesh of [outer, core]) {
        if (!mesh) continue;
        context.scene.remove(mesh);
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((material) => material.dispose());
        } else {
          mesh.material.dispose();
        }
      }
      outer = null;
      core = null;
      boostTexture?.dispose();
      boostTexture = null;
      instances.clear();
      visibleInstances.clear();
    },
  };
}
