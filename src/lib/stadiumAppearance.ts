import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  HemisphereLight,
  Material,
  Mesh,
  MeshStandardMaterial,
  type ToneMapping,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

interface MaterialState {
  color?: Color;
  emissive?: Color;
  emissiveIntensity?: number;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  transparent?: boolean;
  depthWrite?: boolean;
}

/**
 * Refines existing arena materials in place, preserving batching and draw-call
 * counts. No post-processing pass or additional geometry is introduced.
 */
export function createStadiumAppearancePlugin(): PlayerPlugin {
  const originals = new Map<Material, MaterialState>();
  const seen = new WeakSet<Material>();
  let previousExposure = 1;
  let previousToneMapping: ToneMapping = ACESFilmicToneMapping;
  let fill: HemisphereLight | null = null;
  let lastScanAt = Number.NEGATIVE_INFINITY;

  const tune = (material: Material, hint: string) => {
    if (seen.has(material)) return;
    seen.add(material);
    if (!(material instanceof MeshStandardMaterial)) return;
    originals.set(material, {
      color: material.color.clone(),
      emissive: material.emissive.clone(),
      emissiveIntensity: material.emissiveIntensity,
      metalness: material.metalness,
      roughness: material.roughness,
      opacity: material.opacity,
      transparent: material.transparent,
      depthWrite: material.depthWrite,
    });

    if (/rocket-league-mannfield/i.test(hint)) {
      // This material already uses Rocket League's authored diffuse. Preserve
      // its white markings instead of applying the generic grass tint.
      material.roughness = 0.96;
      material.metalness = 0;
    } else if (/grass|field|pitch|turf|cesped/i.test(hint)) {
      material.color.multiply(new Color(0x8fc49a));
      material.roughness = 0.92;
      material.metalness = 0;
    } else if (/glass|transparent|plexi|shield/i.test(hint)) {
      material.color.lerp(new Color(0xaedfff), 0.18);
      material.roughness = 0.18;
      material.metalness = Math.min(0.12, material.metalness);
      material.transparent = true;
      material.opacity = Math.min(material.opacity, 0.34);
      material.depthWrite = false;
    } else if (/goal|net|frame|post|arco/i.test(hint)) {
      material.roughness = 0.34;
      material.metalness = Math.max(0.4, material.metalness);
      material.emissive.copy(material.color).multiplyScalar(0.045);
      material.emissiveIntensity = 0.55;
    } else {
      material.roughness = Math.max(0.5, material.roughness);
    }
    material.needsUpdate = true;
  };

  return {
    id: "stadium-appearance",
    setup(context: PlayerPluginContext) {
      previousExposure = context.renderer.toneMappingExposure;
      previousToneMapping = context.renderer.toneMapping;
      context.renderer.toneMapping = ACESFilmicToneMapping;
      context.renderer.toneMappingExposure = 1.08;
      // No skybox is loaded (`environment: false`), so any gap in the arena
      // shell would otherwise show the renderer's default black clear color.
      // A plain sky tone reads as an actual background instead of a glitch.
      if (!context.scene.background) {
        context.scene.background = new Color(0x101820);
      }
      fill = new HemisphereLight(0x9bd7ff, 0x172015, 0.48);
      fill.name = "stadium-hemisphere-fill";
      context.scene.add(fill);
      for (const object of context.scene.children) {
        if (object instanceof AmbientLight) object.intensity *= 0.72;
        if (object instanceof DirectionalLight) object.intensity *= 1.08;
      }
    },
    beforeRender(context: PlayerRenderContext) {
      const now = performance.now();
      if (now - lastScanAt < 900) return;
      lastScanAt = now;
      const meshes = context.player.arenaManager.arenaMeshes as Mesh[];
      for (const mesh of meshes) {
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const material of materials) {
          tune(material, `${mesh.name} ${material.name}`);
        }
      }
      for (const object of context.scene.children) {
        if (!(object instanceof Mesh) || !object.name.startsWith("stadium-batch-")) {
          continue;
        }
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) {
          tune(material, `${object.name} ${material.name}`);
        }
      }
    },
    teardown(context: PlayerPluginContext) {
      context.renderer.toneMapping = previousToneMapping;
      context.renderer.toneMappingExposure = previousExposure;
      context.scene.background = null;
      if (fill) context.scene.remove(fill);
      fill = null;
      for (const [material, state] of originals) {
        const target = material as MeshStandardMaterial;
        if (state.color) target.color.copy(state.color);
        if (state.emissive) target.emissive.copy(state.emissive);
        if (state.emissiveIntensity !== undefined) {
          target.emissiveIntensity = state.emissiveIntensity;
        }
        if (state.metalness !== undefined) target.metalness = state.metalness;
        if (state.roughness !== undefined) target.roughness = state.roughness;
        if (state.opacity !== undefined) target.opacity = state.opacity;
        if (state.transparent !== undefined) {
          target.transparent = state.transparent;
        }
        if (state.depthWrite !== undefined) target.depthWrite = state.depthWrite;
        target.needsUpdate = true;
      }
      originals.clear();
    },
  };
}
