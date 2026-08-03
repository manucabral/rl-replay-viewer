import {
  Color,
  CompressedTexture,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Texture,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import { resolveCarVisual } from "./carVisualFidelity";

type SurfaceKind = "paint" | "glass" | "rubber" | "metal" | "generic";

type SourceMaterial = Material & {
  color?: Color;
  emissive?: Color;
  map?: Texture | null;
  normalMap?: Texture | null;
  roughnessMap?: Texture | null;
  metalnessMap?: Texture | null;
  aoMap?: Texture | null;
  emissiveMap?: Texture | null;
  alphaMap?: Texture | null;
  transparent?: boolean;
  opacity?: number;
  alphaTest?: number;
  side?: number;
  vertexColors?: boolean;
};

function surfaceKind(hint: string): SurfaceKind {
  if (/glass|window|windshield|windscreen/i.test(hint)) return "glass";
  if (/tire|tyre|rubber|wheel/i.test(hint)) return "rubber";
  if (/metal|chrome|rim|exhaust|engine|trim/i.test(hint)) return "metal";
  if (/body|paint|carpaint|chassis|primary|secondary/i.test(hint)) return "paint";
  return "generic";
}

function textureId(texture: Texture | null | undefined) {
  return texture?.uuid ?? "-";
}

function materialKey(source: SourceMaterial, kind: SurfaceKind) {
  return [
    source.type,
    kind,
    source.name,
    source.color?.getHexString() ?? "-",
    source.opacity ?? 1,
    source.transparent ? 1 : 0,
    source.side ?? 0,
    source.vertexColors ? 1 : 0,
    textureId(source.map),
    textureId(source.normalMap),
    textureId(source.roughnessMap),
    textureId(source.metalnessMap),
    textureId(source.aoMap),
    textureId(source.emissiveMap),
    textureId(source.alphaMap),
  ].join("|");
}

function makePbrMaterial(source: SourceMaterial, kind: SurfaceKind) {
  const physicalSurface = kind === "paint" || kind === "glass";
  const material: MeshStandardMaterial =
    physicalSurface
      ? new MeshPhysicalMaterial({
          color: source.color?.clone() ?? new Color(0xffffff),
          emissive: source.emissive?.clone() ?? new Color(0x000000),
          map: source.map ?? null,
          normalMap: source.normalMap ?? null,
          roughnessMap: source.roughnessMap ?? null,
          metalnessMap: source.metalnessMap ?? null,
          aoMap: source.aoMap ?? null,
          emissiveMap: source.emissiveMap ?? null,
          alphaMap: source.alphaMap ?? null,
          alphaTest: source.alphaTest ?? 0,
          opacity: source.opacity ?? 1,
          transparent: source.transparent ?? false,
          side: source.side,
          vertexColors: source.vertexColors ?? false,
        })
      : source instanceof MeshStandardMaterial
      ? source.clone()
      : new MeshStandardMaterial({
          color: source.color?.clone() ?? new Color(0xffffff),
          emissive: source.emissive?.clone() ?? new Color(0x000000),
          map: source.map ?? null,
          normalMap: source.normalMap ?? null,
          aoMap: source.aoMap ?? null,
          emissiveMap: source.emissiveMap ?? null,
          alphaMap: source.alphaMap ?? null,
          alphaTest: source.alphaTest ?? 0,
          opacity: source.opacity ?? 1,
          transparent: source.transparent ?? false,
          side: source.side,
          vertexColors: source.vertexColors ?? false,
        });

  material.name = `${source.name || "car"}-pooled-pbr-${kind}`;
  material.dithering = true;
  material.envMapIntensity = 1.12;

  if (kind === "paint") {
    material.metalness = 0.28;
    material.roughness = 0.3;
    material.envMapIntensity = 1.15;
    const physical = material as MeshPhysicalMaterial;
    physical.clearcoat = 0.62;
    physical.clearcoatRoughness = 0.22;
  } else if (kind === "glass") {
    material.metalness = 0;
    material.roughness = 0.12;
    material.envMapIntensity = 0.92;
    material.transparent = true;
    material.opacity = Math.min(material.opacity, 0.38);
    material.depthWrite = false;
    const physical = material as MeshPhysicalMaterial;
    physical.clearcoat = 0.18;
    physical.clearcoatRoughness = 0.12;
    physical.transmission = 0.12;
    physical.thickness = 0.08;
  } else if (kind === "rubber") {
    material.metalness = 0;
    material.roughness = 0.95;
    material.envMapIntensity = 0.18;
  } else if (kind === "metal") {
    material.metalness = 0.78;
    material.roughness = 0.24;
    material.envMapIntensity = 1.25;
  } else {
    material.metalness = Math.min(material.metalness, 0.28);
    material.roughness = Math.max(material.roughness, 0.48);
  }
  material.needsUpdate = true;
  return material;
}

/**
 * Reuses visually identical car materials across actors. This preserves the
 * embedded GLB textures and gives supported bodies a consistent PBR response
 * without adding geometry, texture copies, or draw calls.
 */
export function createCarPbrMaterialsPlugin(): PlayerPlugin {
  const originals = new Map<Mesh, Material | Material[]>();
  const materialPool = new Map<string, MeshStandardMaterial>();
  const processedRoots = new WeakSet<object>();
  const textureSet = new Set<Texture>();
  let compressedTextureCount = 0;

  const pooled = (source: Material, meshName: string) => {
    const typed = source as SourceMaterial;
    const kind = surfaceKind(`${meshName} ${source.name}`);
    const key = materialKey(typed, kind);
    let material = materialPool.get(key);
    if (!material) {
      material = makePbrMaterial(typed, kind);
      materialPool.set(key, material);
      for (const texture of [
        material.map,
        material.normalMap,
        material.roughnessMap,
        material.metalnessMap,
        material.aoMap,
        material.emissiveMap,
        material.alphaMap,
      ]) {
        if (texture) {
          if (!textureSet.has(texture)) {
            textureSet.add(texture);
            if (texture instanceof CompressedTexture) {
              compressedTextureCount += 1;
            }
          }
        }
      }
    }
    return material;
  };

  const convertMesh = (mesh: Mesh) => {
    if (originals.has(mesh)) return;
    originals.set(mesh, mesh.material);
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((material) =>
          pooled(material, mesh.name),
        )
      : pooled(mesh.material, mesh.name);
  };

  const update = (context: PlayerRenderContext) => {
    let exact = 0;
    let fallback = 0;
    for (const car of context.cars) {
      if (!car.object3d) continue;
      if (processedRoots.has(car.object3d)) {
        if (car.object3d.userData.visualFidelity === "exact") exact += 1;
        else fallback += 1;
        continue;
      }
      const resolution = resolveCarVisual(car.carName, car.hitboxType);
      if (resolution.fidelity === "exact") exact += 1;
      else fallback += 1;
      processedRoots.add(car.object3d);
      car.object3d.userData.requestedCarName = resolution.requestedName;
      car.object3d.userData.renderedCarName = resolution.renderedName;
      car.object3d.userData.visualFidelity = resolution.fidelity;
      car.object3d.traverse((child) => {
        if (child instanceof Mesh) convertMesh(child);
      });
    }
    context.container.dataset.carModelsExact = String(exact);
    context.container.dataset.carModelsFallback = String(fallback);
    context.container.dataset.carPbrMaterials = String(materialPool.size);
    context.container.dataset.carPbrTextures = String(textureSet.size);
    context.container.dataset.carCompressedTextures = String(
      compressedTextureCount,
    );
    context.container.dataset.carTextureMode =
      compressedTextureCount > 0 ? "ktx2-shared" : "embedded-shared";
  };

  return {
    id: "car-pbr-materials",
    beforeRender: update,
    teardown(context: PlayerPluginContext) {
      for (const [mesh, material] of originals) mesh.material = material;
      originals.clear();
      for (const material of materialPool.values()) material.dispose();
      materialPool.clear();
      textureSet.clear();
      compressedTextureCount = 0;
      delete context.container.dataset.carModelsExact;
      delete context.container.dataset.carModelsFallback;
      delete context.container.dataset.carPbrMaterials;
      delete context.container.dataset.carPbrTextures;
      delete context.container.dataset.carCompressedTextures;
      delete context.container.dataset.carTextureMode;
    },
  };
}
