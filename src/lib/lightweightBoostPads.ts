import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  RingGeometry,
  type BufferGeometry,
  type ColorRepresentation,
  type Material,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import { parsePskxStaticMesh } from "./pskxStaticMesh";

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
}

interface PadLayer {
  mesh: InstancedMesh;
  y: number;
}

interface OriginalPadAssets {
  small: BufferGeometry;
  bigBase: BufferGeometry;
  bigGlow: BufferGeometry;
}

const BOOST_PAD_ROOT = "models/boost-pads/";
// The extracted UE3 mesh depends on a packed, multi-channel material graph.
// Rendering it as a regular web material produces black geometry. Keep the
// source assets archived, but use the yellow instanced representation until
// that full material graph is reproduced.
const USE_EXPERIMENTAL_ORIGINAL_MESHES = false;
const availableSmall = 0xffd83d;
const availableBig = 0xffb000;
const availableSmallCore = 0xffffb5;
const availableBigCore = 0xffe066;
const depletedSmall = 0xa88b28;
const depletedBig = 0x9f7618;
const depletedCore = 0xc6a83c;
const transformHelper = new Object3D();

export type BoostCullingLevel = "full" | "adaptive" | "aggressive";

export interface LightweightBoostPadsPlugin extends PlayerPlugin {
  setCullingLevel: (level: BoostCullingLevel) => void;
}

function createMaterial(color: ColorRepresentation, opacity = 1) {
  return new MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    vertexColors: true,
    toneMapped: false,
  });
}

function resolveAssetUrl(path: string, base: string | URL | undefined): string {
  const root = new URL(String(base ?? "/"), window.location.href);
  const normalized = root.href.endsWith("/") ? root.href : `${root.href}/`;
  return new URL(path, normalized).href;
}

async function loadMesh(
  path: string,
  base: string | URL | undefined,
): Promise<BufferGeometry> {
  const response = await fetch(resolveAssetUrl(path, base));
  if (!response.ok) {
    throw new Error(`Boost-pad mesh request failed: ${response.status}`);
  }
  return parsePskxStaticMesh(await response.arrayBuffer()).geometry;
}

async function loadOriginalAssets(
  context: PlayerPluginContext,
): Promise<OriginalPadAssets> {
  const base = context.options.assetBase;
  const [small, bigBase, bigGlow] = await Promise.all([
    loadMesh(`${BOOST_PAD_ROOT}BoostPad_Small_02_SM.pskx`, base),
    loadMesh(`${BOOST_PAD_ROOT}BoostPad_Large.pskx`, base),
    loadMesh(`${BOOST_PAD_ROOT}BoostPad_Large_Glow.pskx`, base),
  ]);
  return { small, bigBase, bigGlow };
}

function createOriginalMaterial(glow = false) {
  return new MeshBasicMaterial({
    color: 0xffffff,
    // UE3's exported sheet is a packed material mask, not a conventional
    // diffuse. The original mesh supplies the silhouette; the live instance
    // color supplies an unambiguous yellow without black RGB channels.
    map: null,
    transparent: true,
    opacity: glow ? 0.88 : 0.96,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    vertexColors: true,
    toneMapped: false,
  });
}

function createLayer(
  geometry:
    | BufferGeometry
    | CylinderGeometry
    | IcosahedronGeometry
    | RingGeometry,
  material: Material,
  count: number,
  y: number,
) {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 140;
  return { mesh, y };
}

function createOriginalLayer(
  geometry: BufferGeometry,
  count: number,
  name: string,
  glow = false,
) {
  const layer = createLayer(
    geometry,
    createOriginalMaterial(glow),
    count,
    0,
  );
  layer.mesh.name = name;
  return layer;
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
  const shell = available
    ? pad.entity.isBig
      ? availableBig
      : availableSmall
    : pad.entity.isBig
      ? depletedBig
      : depletedSmall;
  const core = available
    ? pad.entity.isBig
      ? availableBigCore
      : availableSmallCore
    : depletedCore;
  pad.layers.forEach((layer, index) => {
    layer.mesh.setColorAt(pad.instance, new Color(index === 0 ? shell : core));
    if (layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
  });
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
  let activePadMap: Map<number, BoostPadEntity> | null = null;
  let setupGeneration = 0;

  const setup = (context: PlayerPluginContext) => {
    const generation = ++setupGeneration;
    if (layers.length) teardownLayers(context, layers);
    layers = [];
    pads = [];
    const padMap = context.player.adapter.boostPads as Map<
      number,
      BoostPadEntity
    >;
    activePadMap = padMap;
    const entities = Array.from(padMap.values());
    const small = entities.filter((pad) => !pad.isBig);
    const big = entities.filter((pad) => pad.isBig);

    const smallLayers = [
      createLayer(
        new CylinderGeometry(66, 59, 12, 18),
        createMaterial(0xffffff, 1),
        small.length,
        19,
      ),
      createLayer(
        new CylinderGeometry(40, 40, 15, 18),
        createMaterial(0xffffff, 1),
        small.length,
        27,
      ),
    ];
    const bigLayers = [
      createLayer(
        new CylinderGeometry(104, 104, 8, 20),
        createMaterial(0xffffff, 0.96),
        big.length,
        12,
      ),
      createLayer(
        new IcosahedronGeometry(52, 1),
        createMaterial(0xffffff, 1),
        big.length,
        148,
      ),
    ];
    smallLayers[0].mesh.name = "boost-pad-small-shell";
    smallLayers[1].mesh.name = "boost-pad-small-core";
    bigLayers[0].mesh.name = "boost-pad-big-shell";
    bigLayers[1].mesh.name = "boost-pad-big-core";
    layers = [...smallLayers, ...bigLayers];
    layers.forEach(({ mesh }) => context.scene.add(mesh));
    if (context.container) {
      context.container.dataset.boostPadDrawCalls = String(layers.length);
    }

    const register = (entity: BoostPadEntity, index: number, padLayers: PadLayer[]) => {
      padLayers.forEach((layer) => setInstanceTransform(layer, index, entity));
      const pad: PadInstance = {
        entity,
        instance: index,
        layers: padLayers,
        available: !entity.isAvailable,
      };
      updatePadColor(pad, true);
      pads.push(pad);
    };
    small.forEach((entity, index) => register(entity, index, smallLayers));
    big.forEach((entity, index) => register(entity, index, bigLayers));
    layers.forEach(({ mesh }) => {
      mesh.instanceMatrix.needsUpdate = true;
    });

    if (!USE_EXPERIMENTAL_ORIGINAL_MESHES) {
      if (context.container) {
        context.container.dataset.boostPadSource =
          "optimized-yellow-instanced";
      }
      return;
    }

    void loadOriginalAssets(context)
      .then((assets) => {
        if (generation !== setupGeneration) {
          assets.small.dispose();
          assets.bigBase.dispose();
          assets.bigGlow.dispose();
          return;
        }

        teardownLayers(context, layers);
        const originalSmall = [
          createOriginalLayer(
            assets.small,
            small.length,
            "boost-pad-small-shell",
          ),
        ];
        const originalBig = [
          createOriginalLayer(
            assets.bigBase,
            big.length,
            "boost-pad-big-shell",
          ),
          createOriginalLayer(
            assets.bigGlow,
            big.length,
            "boost-pad-big-core",
            true,
          ),
        ];
        layers = [...originalSmall, ...originalBig];
        layers.forEach(({ mesh }) => context.scene.add(mesh));
        pads = [];
        small.forEach((entity, index) =>
          register(entity, index, originalSmall),
        );
        big.forEach((entity, index) => register(entity, index, originalBig));
        layers.forEach(({ mesh }) => {
          mesh.instanceMatrix.needsUpdate = true;
        });
        context.container.dataset.boostPadSource =
          "rocket-league-eurostadium-static";
        context.container.dataset.boostPadDrawCalls = String(layers.length);
      })
      .catch((error: unknown) => {
        if (generation !== setupGeneration) return;
        if (context.container) {
          context.container.dataset.boostPadSource = "procedural-fallback";
        }
        console.warn("[BoostPads] Original assets unavailable.", error);
      });
  };

  const update = (context: PlayerRenderContext) => {
    const currentPadMap = context.player.adapter.boostPads as Map<
      number,
      BoostPadEntity
    >;
    if (currentPadMap !== activePadMap) {
      setup(context);
    }
    for (const pad of pads) updatePadColor(pad);
  };

  return {
    // The engine checks this exact id before installing its detailed fallback.
    id: "boost-pads",
    setup,
    beforeRender: update,
    setCullingLevel(_nextLevel) {
      // Four instanced meshes cover all 34 pads. Per-pad culling saved no draw
      // calls and could hide the whole layout before camera matrices settled.
    },
    teardown(context) {
      setupGeneration += 1;
      teardownLayers(context, layers);
      layers = [];
      pads = [];
      activePadMap = null;
      if (context.container) {
        delete context.container.dataset.boostPadSource;
        delete context.container.dataset.boostPadDrawCalls;
      }
    },
  };
}
