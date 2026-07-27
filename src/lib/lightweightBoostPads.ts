import {
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  RingGeometry,
  Vector3,
  type ColorRepresentation,
  type Material,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

type BoostPadEntity = {
  isBig: boolean;
  isAvailable: boolean;
  position: { x: number; y: number };
};

interface PadInstance {
  entity: BoostPadEntity;
  instance: number;
  layers: PadLayer[];
  available: boolean;
  visible: boolean;
}

interface PadLayer {
  mesh: InstancedMesh;
  y: number;
}

const availableYellow = 0xffc400;
const availableCore = 0xffff9a;
const depletedYellow = 0x8f7008;
const depletedCore = 0xd4aa16;
const hiddenMatrix = new Matrix4().makeScale(0.0001, 0.0001, 0.0001);
const transformHelper = new Object3D();

export type BoostCullingLevel = "full" | "adaptive" | "aggressive";

export interface LightweightBoostPadsPlugin extends PlayerPlugin {
  setCullingLevel: (level: BoostCullingLevel) => void;
}

const CULL_DISTANCE: Record<BoostCullingLevel, number> = {
  full: 7600,
  adaptive: 5600,
  aggressive: 3800,
};

function createMaterial(color: ColorRepresentation, opacity = 1) {
  return new MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity === 1,
    vertexColors: true,
    toneMapped: false,
  });
}

function createLayer(
  geometry: CylinderGeometry | IcosahedronGeometry | RingGeometry,
  material: Material,
  count: number,
  y: number,
) {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  return { mesh, y };
}

function setInstanceTransform(
  layer: PadLayer,
  instance: number,
  entity: BoostPadEntity,
) {
  transformHelper.position.set(entity.position.x, layer.y, entity.position.y);
  transformHelper.scale.set(1, 1, 1);
  transformHelper.updateMatrix();
  layer.mesh.setMatrixAt(instance, transformHelper.matrix);
}

function updatePadColor(pad: PadInstance, force = false) {
  const available = pad.entity.isAvailable;
  if (!force && available === pad.available) return;
  pad.available = available;
  const shell = available ? availableYellow : depletedYellow;
  const core = available ? availableCore : depletedCore;
  pad.layers.forEach((layer, index) => {
    layer.mesh.setColorAt(pad.instance, new Color(index === 0 ? shell : core));
    if (layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
  });
}

function setPadVisible(pad: PadInstance, visible: boolean) {
  if (pad.visible === visible) return false;
  pad.visible = visible;
  for (const layer of pad.layers) {
    if (visible) setInstanceTransform(layer, pad.instance, pad.entity);
    else layer.mesh.setMatrixAt(pad.instance, hiddenMatrix);
  }
  return true;
}

function teardownLayers(context: PlayerPluginContext, layers: PadLayer[]) {
  layers.forEach(({ mesh }) => {
    context.scene.remove(mesh);
    mesh.geometry.dispose();
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach((material) => material.dispose());
    } else {
      mesh.material.dispose();
    }
  });
}

/**
 * Low-draw-call boost visualization. All mini pads share two instanced meshes
 * and all full pads share two more, while preserving each pad's live state.
 */
export function createLightweightBoostPadsPlugin(): LightweightBoostPadsPlugin {
  let layers: PadLayer[] = [];
  let pads: PadInstance[] = [];
  let cullingLevel: BoostCullingLevel = "adaptive";
  let lastCullAt = Number.NEGATIVE_INFINITY;
  const padPosition = new Vector3();
  const projected = new Vector3();

  const setup = (context: PlayerPluginContext) => {
    const entities = Array.from(
      (
        context.player.adapter.boostPads as Map<number, BoostPadEntity>
      ).values(),
    );
    const small = entities.filter((pad) => !pad.isBig);
    const big = entities.filter((pad) => pad.isBig);

    const smallLayers = [
      createLayer(
        new CylinderGeometry(45, 41, 7, 12),
        createMaterial(0xffffff),
        small.length,
        10,
      ),
      createLayer(
        new CylinderGeometry(25, 25, 8, 12),
        createMaterial(0xffffff),
        small.length,
        15,
      ),
    ];
    const bigLayers = [
      createLayer(
        new CylinderGeometry(74, 74, 5, 16),
        createMaterial(0xffffff, 0.82),
        big.length,
        6,
      ),
      createLayer(
        new IcosahedronGeometry(37, 1),
        createMaterial(0xffffff, 0.9),
        big.length,
        130,
      ),
    ];
    smallLayers[0].mesh.name = "boost-pad-small-shell";
    smallLayers[1].mesh.name = "boost-pad-small-core";
    bigLayers[0].mesh.name = "boost-pad-big-shell";
    bigLayers[1].mesh.name = "boost-pad-big-core";
    layers = [...smallLayers, ...bigLayers];
    layers.forEach(({ mesh }) => context.scene.add(mesh));

    const register = (entity: BoostPadEntity, index: number, padLayers: PadLayer[]) => {
      padLayers.forEach((layer) => setInstanceTransform(layer, index, entity));
      const pad: PadInstance = {
        entity,
        instance: index,
        layers: padLayers,
        available: !entity.isAvailable,
        visible: true,
      };
      updatePadColor(pad, true);
      pads.push(pad);
    };
    small.forEach((entity, index) => register(entity, index, smallLayers));
    big.forEach((entity, index) => register(entity, index, bigLayers));
    layers.forEach(({ mesh }) => {
      mesh.instanceMatrix.needsUpdate = true;
    });
  };

  const update = (context: PlayerRenderContext) => {
    for (const pad of pads) updatePadColor(pad);
    const now = performance.now();
    if (now - lastCullAt < 240) return;
    lastCullAt = now;

    const dirtyMeshes = new Set<InstancedMesh>();
    for (const pad of pads) {
      padPosition.set(
        pad.entity.position.x,
        pad.entity.isBig ? 130 : 15,
        pad.entity.position.y,
      );
      const distance = context.camera.position.distanceTo(padPosition);
      projected.copy(padPosition).project(context.camera);
      const distanceLimit =
        CULL_DISTANCE[cullingLevel] * (pad.entity.isAvailable ? 1 : 0.62);
      const inView =
        projected.z >= -1 &&
        projected.z <= 1 &&
        projected.x >= -1.18 &&
        projected.x <= 1.18 &&
        projected.y >= -1.2 &&
        projected.y <= 1.2;
      if (setPadVisible(pad, distance <= distanceLimit && inView)) {
        for (const layer of pad.layers) dirtyMeshes.add(layer.mesh);
      }
    }
    for (const mesh of dirtyMeshes) mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    // The engine checks this exact id before installing its detailed fallback.
    id: "boost-pads",
    setup,
    beforeRender: update,
    setCullingLevel(nextLevel) {
      cullingLevel = nextLevel;
      lastCullAt = Number.NEGATIVE_INFINITY;
    },
    teardown(context) {
      teardownLayers(context, layers);
      layers = [];
      pads = [];
      lastCullAt = Number.NEGATIVE_INFINITY;
    },
  };
}
