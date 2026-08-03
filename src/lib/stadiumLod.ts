import {
  Color,
  InstancedMesh,
  Mesh,
  SkinnedMesh,
  type BufferGeometry,
  type Material,
  type Texture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export type StadiumLodLevel = "full" | "reduced" | "minimal";

export interface StadiumLodPlugin extends PlayerPlugin {
  setLevel: (level: StadiumLodLevel) => void;
  getLevel: () => StadiumLodLevel;
  getBatchStats: () => {
    sourceMeshes: number;
    batches: number;
    instances: number;
    savedDrawCalls: number;
  };
}

// "roof"/"plafond" (the arena ceiling) is deliberately excluded from this
// list: stripping it left an open gap with nothing behind it (no skybox is
// loaded — see `environment: false` in useReplaySession.ts), so any camera
// angle that looked through where the roof used to be rendered as a solid
// black hole. Free camera and ball-orbit both sweep through that angle
// routinely, which read as a periodic "black screen" bug.
const DECORATIVE_PATTERN =
  /advert|banner|banni|glow|gradient|detail|hexagone|transparent/i;
const ESSENTIAL_PATTERN =
  /terrain|field|sol|floor|pitch|cage|goal|but|wall|mur|contour|ligne|line|centre|center|roof|plafond/i;
const STOCK_FIELD_DETAIL_PATTERN = /^(?:Détail_Metal|Field_Mid_A)/i;

function materialsOf(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

export function stadiumMeshVisible(
  mesh: Mesh,
  level: StadiumLodLevel,
): boolean {
  const signature = [
    mesh.name,
    ...materialsOf(mesh).map((material) => material.name),
  ].join(" ");
  // These raised metal arrows belong to the generic stadium and overlap the
  // Rocket League boost-pad layout. Exclude them before batching as well as
  // from every LOD; otherwise their merged copy remains visible.
  if (STOCK_FIELD_DETAIL_PATTERN.test(mesh.name)) return false;
  if (level === "full") return true;
  if (ESSENTIAL_PATTERN.test(signature)) return true;
  if (DECORATIVE_PATTERN.test(signature)) return false;
  if (level === "minimal") {
    return !materialsOf(mesh).some(
      (material) => material.transparent || material.opacity < 1,
    );
  }
  return true;
}

interface StadiumBatch {
  mesh: Mesh;
  visibleAt: Record<StadiumLodLevel, boolean>;
  ownsGeometry: boolean;
  instances: number;
}

function geometrySignature(geometry: BufferGeometry): string {
  const attributes = Object.entries(geometry.attributes)
    .map(
      ([name, attribute]) =>
        `${name}:${attribute.itemSize}:${attribute.normalized}:${
          attribute.array.constructor.name
        }`,
    )
    .sort()
    .join("|");
  return `${geometry.index ? "indexed" : "plain"}|${attributes}`;
}

type BatchableMaterial = Material & {
  color?: Color;
  emissive?: Color;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  map?: Texture | null;
  alphaMap?: Texture | null;
  normalMap?: Texture | null;
  roughnessMap?: Texture | null;
  metalnessMap?: Texture | null;
  emissiveMap?: Texture | null;
  aoMap?: Texture | null;
  lightMap?: Texture | null;
  envMap?: Texture | null;
  flatShading?: boolean;
  wireframe?: boolean;
};

function appearanceClass(mesh: Mesh, material: Material): string {
  const hint = `${mesh.name} ${material.name}`;
  if (/grass|field|pitch|turf|cesped/i.test(hint)) return "grass";
  if (/glass|transparent|plexi|shield/i.test(hint)) return "glass";
  if (/goal|net|frame|post|arco/i.test(hint)) {
    if (/blue|team[_ -]?0/i.test(hint)) return "goal-blue";
    if (/orange|team[_ -]?1/i.test(hint)) return "goal-orange";
    return "goal-neutral";
  }
  return "generic";
}

/** Stable visual identity used to share equivalent static stadium materials. */
export function stadiumMaterialSignature(material: Material): string {
  const candidate = material as BatchableMaterial;
  const textureId = (texture?: Texture | null) => texture?.uuid ?? "";
  return JSON.stringify([
    material.type,
    candidate.color?.getHexString() ?? "",
    candidate.emissive?.getHexString() ?? "",
    candidate.emissiveIntensity ?? "",
    candidate.roughness ?? "",
    candidate.metalness ?? "",
    material.opacity,
    material.transparent,
    material.alphaTest,
    material.side,
    material.depthTest,
    material.depthWrite,
    material.blending,
    material.vertexColors,
    candidate.flatShading ?? false,
    candidate.wireframe ?? false,
    textureId(candidate.map),
    textureId(candidate.alphaMap),
    textureId(candidate.normalMap),
    textureId(candidate.roughnessMap),
    textureId(candidate.metalnessMap),
    textureId(candidate.emissiveMap),
    textureId(candidate.aoMap),
    textureId(candidate.lightMap),
    textureId(candidate.envMap),
    material.customProgramCacheKey(),
  ]);
}

function batchKey(mesh: Mesh, material: Material): string {
  const visibility = (["full", "reduced", "minimal"] as const)
    .map((candidate) => (stadiumMeshVisible(mesh, candidate) ? "1" : "0"))
    .join("");
  return `${stadiumMaterialSignature(material)}|${appearanceClass(
    mesh,
    material,
  )}|${visibility}|${geometrySignature(mesh.geometry)}`;
}

/**
 * Removes only cosmetic stadium meshes. The playing field, walls and goals
 * stay visible at every level so the replay remains readable.
 */
export function createStadiumLodPlugin(): StadiumLodPlugin {
  let level: StadiumLodLevel = "full";
  let appliedLevel: StadiumLodLevel | null = null;
  let knownMeshCount = -1;
  let batchedForMeshCount = -1;
  const originalVisibility = new Map<Mesh, boolean>();
  const batchedOriginals = new Set<Mesh>();
  const batches: StadiumBatch[] = [];

  const disposeBatches = (context: PlayerPluginContext | PlayerRenderContext) => {
    for (const batch of batches) {
      context.scene.remove(batch.mesh);
      if (batch.ownsGeometry) batch.mesh.geometry.dispose();
    }
    batches.length = 0;
    for (const mesh of batchedOriginals) {
      mesh.visible = originalVisibility.get(mesh) ?? true;
    }
    batchedOriginals.clear();
  };

  const buildBatches = (
    context: PlayerPluginContext | PlayerRenderContext,
    meshes: Mesh[],
  ) => {
    if (batchedForMeshCount === meshes.length || meshes.length === 0) return;
    disposeBatches(context);
    batchedForMeshCount = meshes.length;

    const groups = new Map<string, { material: Material; meshes: Mesh[] }>();
    for (const mesh of meshes) {
      if (!originalVisibility.has(mesh)) {
        originalVisibility.set(mesh, mesh.visible);
      }
      if (
        !mesh.visible ||
        // These pieces are replaced asynchronously by rocketLeagueField.
        // Keeping them out of merged batches lets that plugin hide the stock
        // geometry without leaving an immutable duplicate behind.
        /^(?:Détail_Metal|Field_Mid_A|Terrain_Field(?:$|_))/i.test(mesh.name) ||
        mesh instanceof SkinnedMesh ||
        Array.isArray(mesh.material) ||
        mesh.material.transparent ||
        mesh.material.opacity < 1 ||
        Object.keys(mesh.geometry.morphAttributes).length > 0
      ) {
        continue;
      }
      const key = batchKey(mesh, mesh.material);
      const group = groups.get(key);
      if (group) group.meshes.push(mesh);
      else groups.set(key, { material: mesh.material, meshes: [mesh] });
    }

    let batchIndex = 0;
    for (const group of groups.values()) {
      if (group.meshes.length < 2) continue;
      const sharedGeometry = group.meshes.every(
        (mesh) => mesh.geometry === group.meshes[0].geometry,
      );
      let batch: Mesh;
      let ownsGeometry = false;
      if (sharedGeometry) {
        const instanced = new InstancedMesh(
          group.meshes[0].geometry,
          group.material,
          group.meshes.length,
        );
        group.meshes.forEach((mesh, index) => {
          mesh.updateWorldMatrix(true, false);
          instanced.setMatrixAt(index, mesh.matrixWorld);
        });
        instanced.instanceMatrix.needsUpdate = true;
        instanced.computeBoundingBox();
        instanced.computeBoundingSphere();
        batch = instanced;
      } else {
        const clones = group.meshes.map((mesh) => {
          mesh.updateWorldMatrix(true, false);
          return mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        });
        const merged = mergeGeometries(clones, false);
        clones.forEach((geometry) => geometry.dispose());
        if (!merged) continue;
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        batch = new Mesh(merged, group.material);
        ownsGeometry = true;
      }
      batch.name = `stadium-batch-${batchIndex++}`;
      batch.castShadow = false;
      batch.receiveShadow = true;
      batch.renderOrder = Math.max(
        ...group.meshes.map((mesh) => mesh.renderOrder),
      );
      context.scene.add(batch);
      batches.push({
        mesh: batch,
        visibleAt: {
          full: stadiumMeshVisible(group.meshes[0], "full"),
          reduced: stadiumMeshVisible(group.meshes[0], "reduced"),
          minimal: stadiumMeshVisible(group.meshes[0], "minimal"),
        },
        ownsGeometry,
        instances: sharedGeometry ? group.meshes.length : 0,
      });
      for (const mesh of group.meshes) {
        mesh.visible = false;
        batchedOriginals.add(mesh);
      }
    }
    appliedLevel = null;
  };

  const apply = (context: PlayerPluginContext | PlayerRenderContext) => {
    const meshes = context.player.arenaManager.arenaMeshes as Mesh[];
    buildBatches(context, meshes);
    if (appliedLevel === level && knownMeshCount === meshes.length) return;
    knownMeshCount = meshes.length;
    appliedLevel = level;
    for (const mesh of meshes) {
      if (!originalVisibility.has(mesh)) {
        originalVisibility.set(mesh, mesh.visible);
      }
      const originallyVisible = originalVisibility.get(mesh) ?? true;
      mesh.visible =
        !batchedOriginals.has(mesh) &&
        originallyVisible &&
        stadiumMeshVisible(mesh, level);
    }
    for (const batch of batches) batch.mesh.visible = batch.visibleAt[level];
  };

  return {
    id: "stadium-lod",
    setup(context) {
      appliedLevel = null;
      knownMeshCount = -1;
      batchedForMeshCount = -1;
      apply(context);
    },
    beforeRender: apply,
    setLevel(nextLevel) {
      if (level === nextLevel) return;
      level = nextLevel;
      appliedLevel = null;
    },
    getLevel() {
      return level;
    },
    getBatchStats() {
      return {
        sourceMeshes: batchedOriginals.size,
        batches: batches.length,
        instances: batches.reduce((total, batch) => total + batch.instances, 0),
        savedDrawCalls: Math.max(0, batchedOriginals.size - batches.length),
      };
    },
    teardown(context) {
      disposeBatches(context);
      for (const [mesh, visible] of originalVisibility) mesh.visible = visible;
      originalVisibility.clear();
      appliedLevel = null;
      knownMeshCount = -1;
      batchedForMeshCount = -1;
    },
  };
}
