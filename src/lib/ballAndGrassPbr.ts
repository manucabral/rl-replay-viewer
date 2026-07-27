import {
  Color,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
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
}

function isGrass(hint: string) {
  return /grass|field|pitch|turf|cesped/i.test(hint);
}

export function createBallAndGrassPbrPlugin(): PlayerPlugin {
  const grassStates = new Map<MeshStandardMaterial, MaterialState>();
  const ballOriginals = new Map<Mesh, Material | Material[]>();
  const processedBallRoots = new WeakSet<object>();
  let lastGrassScan = Number.NEGATIVE_INFINITY;

  const tuneBallMaterial = (source: Material, maxAnisotropy: number) => {
    if (source instanceof MeshPhysicalMaterial) {
      const material = source.clone();
      material.metalness = 0.38;
      material.roughness = 0.34;
      material.clearcoat = 0.42;
      material.clearcoatRoughness = 0.2;
      material.envMapIntensity = 1.25;
      material.dithering = true;
      if (material.map) material.map.anisotropy = maxAnisotropy;
      return material;
    }
    if (source instanceof MeshStandardMaterial) {
      const material = source.clone();
      material.metalness = 0.38;
      material.roughness = 0.34;
      material.envMapIntensity = 1.25;
      material.dithering = true;
      if (material.map) material.map.anisotropy = maxAnisotropy;
      return material;
    }
    return source;
  };

  const tuneGrass = (material: Material, hint: string, maxAnisotropy: number) => {
    if (!(material instanceof MeshStandardMaterial) || !isGrass(hint)) return;
    if (grassStates.has(material)) return;
    grassStates.set(material, {
      color: material.color.clone(),
      roughness: material.roughness,
      metalness: material.metalness,
      envMapIntensity: material.envMapIntensity,
    });
    material.color.lerp(new Color(0x76b982), 0.14);
    material.roughness = 0.86;
    material.metalness = 0;
    material.envMapIntensity = 0.52;
    if (material.map) material.map.anisotropy = maxAnisotropy;
    if (material.normalMap) material.normalScale.set(0.55, 0.55);
    material.dithering = true;
    material.needsUpdate = true;
  };

  return {
    id: "ball-grass-pbr",
    beforeRender(context: PlayerRenderContext) {
      // Use the hardware's own max (typically 16 on any discrete GPU) — on
      // real hardware acceleration the cost is a rounding error next to draw
      // calls and shading; it only mattered as a cap on the software/WARP
      // fallback this app also has to run under.
      const maxAnisotropy = context.renderer.capabilities.getMaxAnisotropy();
      const ball = context.ball.object3d;
      if (ball && !processedBallRoots.has(ball)) {
        processedBallRoots.add(ball);
        ball.traverse((child) => {
          if (!(child instanceof Mesh) || ballOriginals.has(child)) return;
          ballOriginals.set(child, child.material);
          child.material = Array.isArray(child.material)
            ? child.material.map((material) =>
                tuneBallMaterial(material, maxAnisotropy),
              )
            : tuneBallMaterial(child.material, maxAnisotropy);
        });
        context.container.dataset.ballMaterial = "pbr-clearcoat";
      }

      const now = performance.now();
      if (now - lastGrassScan < 1200) return;
      lastGrassScan = now;
      const meshes = context.player.arenaManager.arenaMeshes as Mesh[];
      for (const mesh of meshes) {
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const material of materials) {
          tuneGrass(material, `${mesh.name} ${material.name}`, maxAnisotropy);
        }
      }
      context.container.dataset.grassMaterial = "pbr-optimized";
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
        material.needsUpdate = true;
      }
      grassStates.clear();
      delete context.container.dataset.ballMaterial;
      delete context.container.dataset.grassMaterial;
    },
  };
}
