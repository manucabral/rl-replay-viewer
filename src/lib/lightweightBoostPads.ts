import {
  AdditiveBlending,
  CylinderGeometry,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  RingGeometry,
  type BufferGeometry,
  type ColorRepresentation,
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

interface PadLayer {
  mesh: InstancedMesh;
  y: number;
}

interface PadInstance {
  entity: BoostPadEntity;
  instance: number;
  layers: PadLayer[];
  isAvailable: boolean;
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
const transformHelper = new Object3D();
// A boost pad's disc disappears while depleted and pops back on respawn,
// matching Rocket League. Zero scale would leave the instance matrix
// singular, so shrink to a near-zero epsilon instead of hiding it any other
// way (keeps this a single instanced mesh per layer, four draw calls total).
const hiddenScale = 0.0001;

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
    // Pads are additive, but they still belong on the pitch. Disabling depth
    // testing made all 34 instances shine through cars, walls and the field.
    depthTest: true,
    blending: AdditiveBlending,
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

function createOriginalMaterial(color: ColorRepresentation, glow = false) {
  return new MeshBasicMaterial({
    color,
    // UE3's exported sheet is a packed material mask, not a conventional
    // diffuse. The original mesh supplies the silhouette; the material's
    // solid color supplies an unambiguous yellow without black RGB channels.
    map: null,
    transparent: true,
    opacity: glow ? 0.88 : 0.96,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
    toneMapped: false,
  });
}

function createLayer(
  geometry:
    | BufferGeometry
    | CylinderGeometry
    | IcosahedronGeometry
    | RingGeometry,
  material: MeshBasicMaterial,
  count: number,
  y: number,
): PadLayer {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 140;
  return { mesh, y };
}

function createOriginalLayer(
  geometry: BufferGeometry,
  color: ColorRepresentation,
  count: number,
  name: string,
  glow = false,
): PadLayer {
  const layer = createLayer(geometry, createOriginalMaterial(color, glow), count, 0);
  layer.mesh.name = name;
  return layer;
}

function setInstanceScale(pad: PadInstance) {
  pad.layers.forEach((layer) => {
    transformHelper.position.set(
      pad.entity.position.x,
      layer.y,
      pad.entity.position.y,
    );
    transformHelper.scale.setScalar(pad.isAvailable ? 1 : hiddenScale);
    transformHelper.updateMatrix();
    layer.mesh.setMatrixAt(pad.instance, transformHelper.matrix);
    layer.mesh.instanceMatrix.needsUpdate = true;
  });
}

function updatePadAvailability(pad: PadInstance, force = false) {
  const isAvailable = pad.entity.isAvailable;
  if (!force && isAvailable === pad.isAvailable) return;
  pad.isAvailable = isAvailable;
  setInstanceScale(pad);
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
 * Low-draw-call boost visualization. All mini pads share two instanced
 * meshes and all full pads share two more (four draw calls total), while
 * each pad's live availability toggles its own instance scale to zero.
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
        // Match Rocket League's rendered footprint. The previous 66 UU
        // radius made small pads almost fifty percent too wide.
        new CylinderGeometry(45, 41.4, 8, 24),
        createMaterial(availableSmall, 1),
        small.length,
        20,
      ),
      createLayer(
        new CylinderGeometry(21, 21, 5, 20),
        createMaterial(availableSmallCore, 0.78),
        small.length,
        25,
      ),
    ];
    const bigLayers = [
      createLayer(
        new CylinderGeometry(76, 76, 7, 28),
        createMaterial(availableBig, 0.72),
        big.length,
        20,
      ),
      createLayer(
        new IcosahedronGeometry(37, 2),
        createMaterial(availableBigCore, 0.82),
        big.length,
        140,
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
      context.container.dataset.boostPadCount = String(entities.length);
      context.container.dataset.boostPadSmallCount = String(small.length);
      context.container.dataset.boostPadBigCount = String(big.length);
      context.container.dataset.boostPadLayout =
        entities.length === 34 && small.length === 28 && big.length === 6
          ? "34-valid"
          : "incomplete";
    }

    const register = (
      entity: BoostPadEntity,
      index: number,
      padLayers: PadLayer[],
    ) => {
      const pad: PadInstance = {
        entity,
        instance: index,
        layers: padLayers,
        isAvailable: !entity.isAvailable,
      };
      updatePadAvailability(pad, true);
      pads.push(pad);
    };
    small.forEach((entity, index) => register(entity, index, smallLayers));
    big.forEach((entity, index) => register(entity, index, bigLayers));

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
            availableSmall,
            small.length,
            "boost-pad-small-shell",
          ),
        ];
        const originalBig = [
          createOriginalLayer(
            assets.bigBase,
            availableBig,
            big.length,
            "boost-pad-big-shell",
          ),
          createOriginalLayer(
            assets.bigGlow,
            availableBigCore,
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
    for (const pad of pads) updatePadAvailability(pad);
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
        delete context.container.dataset.boostPadCount;
        delete context.container.dataset.boostPadSmallCount;
        delete context.container.dataset.boostPadBigCount;
        delete context.container.dataset.boostPadLayout;
      }
    },
  };
}
