import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  RGBFormat,
  UnsignedByteType,
  Vector2,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

interface MaterialState {
  color: Color;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
  normalMap: DataTexture | null | MeshStandardMaterial["normalMap"];
  normalScale: Vector2;
}

function isGrass(hint: string) {
  return /grass|field|pitch|turf|cesped/i.test(hint);
}

export function createBallAndGrassPbrPlugin(): PlayerPlugin {
  const grassStates = new Map<MeshStandardMaterial, MaterialState>();
  const ballOriginals = new Map<Mesh, Material | Material[]>();
  const processedBallRoots = new WeakSet<object>();
  let grassResourceSignature = "";
  let grassNormalMap: DataTexture | null = null;

  const normalTexture = () => {
    if (grassNormalMap) return grassNormalMap;
    const size = 32;
    const data = new Uint8Array(size * size * 3);
    let seed = 0x6d2b79f5;
    for (let index = 0; index < size * size; index += 1) {
      seed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      seed ^= seed + Math.imul(seed ^ (seed >>> 7), 61 | seed);
      const noise = ((seed ^ (seed >>> 14)) >>> 0) / 4294967296 - 0.5;
      data[index * 3] = Math.round(128 + noise * 34);
      data[index * 3 + 1] = Math.round(128 + noise * 22);
      data[index * 3 + 2] = 246;
    }
    grassNormalMap = new DataTexture(
      data,
      size,
      size,
      RGBFormat,
      UnsignedByteType,
    );
    grassNormalMap.name = "procedural-grass-normal";
    grassNormalMap.colorSpace = NoColorSpace;
    grassNormalMap.wrapS = RepeatWrapping;
    grassNormalMap.wrapT = RepeatWrapping;
    grassNormalMap.repeat.set(180, 120);
    grassNormalMap.minFilter = LinearMipmapLinearFilter;
    grassNormalMap.magFilter = LinearFilter;
    grassNormalMap.generateMipmaps = true;
    grassNormalMap.needsUpdate = true;
    return grassNormalMap;
  };

  const tuneBallMaterial = (source: Material) => {
    if (source instanceof MeshPhysicalMaterial) {
      const material = source.clone();
      material.metalness = 0.05;
      material.roughness = 0.4;
      material.clearcoat = 0.3;
      material.clearcoatRoughness = 0.24;
      material.envMapIntensity = 0.9;
      material.dithering = true;
      return material;
    }
    if (source instanceof MeshStandardMaterial) {
      const material = source.clone();
      material.metalness = 0.05;
      material.roughness = 0.4;
      material.envMapIntensity = 0.9;
      material.dithering = true;
      return material;
    }
    return source;
  };

  const tuneGrass = (material: Material, hint: string) => {
    if (!(material instanceof MeshStandardMaterial) || !isGrass(hint)) return;
    if (grassStates.has(material)) return;
    grassStates.set(material, {
      color: material.color.clone(),
      roughness: material.roughness,
      metalness: material.metalness,
      envMapIntensity: material.envMapIntensity,
      normalMap: material.normalMap,
      normalScale: material.normalScale.clone(),
    });
    material.color.lerp(new Color(0x76b982), 0.14);
    material.roughness = 0.86;
    material.metalness = 0;
    material.envMapIntensity = 0.52;
    material.normalMap ??= normalTexture();
    material.normalScale.set(0.34, 0.34);
    material.dithering = true;
    material.needsUpdate = true;
  };

  return {
    id: "ball-grass-pbr",
    beforeRender(context: PlayerRenderContext) {
      const ball = context.ball.object3d;
      if (ball && !processedBallRoots.has(ball)) {
        processedBallRoots.add(ball);
        ball.traverse((child) => {
          if (!(child instanceof Mesh) || ballOriginals.has(child)) return;
          ballOriginals.set(child, child.material);
          child.material = Array.isArray(child.material)
            ? child.material.map((material) =>
                tuneBallMaterial(material),
              )
            : tuneBallMaterial(child.material);
        });
        context.container.dataset.ballMaterial = "pbr-clearcoat";
      }

      const meshes = context.player.arenaManager.arenaMeshes as Mesh[];
      const nextGrassSignature = `${meshes.length}:${context.renderer.info.memory.textures}`;
      if (grassResourceSignature === nextGrassSignature) return;
      grassResourceSignature = nextGrassSignature;
      for (const mesh of meshes) {
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const material of materials) {
          tuneGrass(material, `${mesh.name} ${material.name}`);
        }
      }
      context.container.dataset.grassMaterial = "pbr-optimized";
      context.container.dataset.grassNormalMap = "procedural-32";
    },
    teardown(context: PlayerPluginContext) {
      for (const [mesh, original] of ballOriginals) {
        const current = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const material of current) {
          if (
            material !== original &&
            !(Array.isArray(original) && original.includes(material))
          ) {
            material.dispose();
          }
        }
        mesh.material = original;
      }
      ballOriginals.clear();
      for (const [material, state] of grassStates) {
        material.color.copy(state.color);
        material.roughness = state.roughness;
        material.metalness = state.metalness;
        material.envMapIntensity = state.envMapIntensity;
        material.normalMap = state.normalMap;
        material.normalScale.copy(state.normalScale);
        material.needsUpdate = true;
      }
      grassStates.clear();
      grassResourceSignature = "";
      grassNormalMap?.dispose();
      grassNormalMap = null;
      delete context.container.dataset.ballMaterial;
      delete context.container.dataset.grassMaterial;
      delete context.container.dataset.grassNormalMap;
    },
  };
}
