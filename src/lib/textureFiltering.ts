import {
  Material,
  Mesh,
  NoColorSpace,
  SRGBColorSpace,
  Texture,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

interface TextureState {
  anisotropy: number;
  colorSpace: string;
}

type TexturedMaterial = Material & {
  map?: Texture | null;
  emissiveMap?: Texture | null;
  normalMap?: Texture | null;
  roughnessMap?: Texture | null;
  metalnessMap?: Texture | null;
  aoMap?: Texture | null;
  alphaMap?: Texture | null;
};

const COLOR_SLOTS = ["map", "emissiveMap"] as const;
const DATA_SLOTS = [
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "aoMap",
  "alphaMap",
] as const;

export function tuneTexture(
  texture: Texture,
  colorSpace: string,
  maxAnisotropy: number,
): boolean {
  const anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  const changed =
    texture.anisotropy !== anisotropy || texture.colorSpace !== colorSpace;
  texture.anisotropy = anisotropy;
  texture.colorSpace = colorSpace;
  if (changed) texture.needsUpdate = true;
  return changed;
}

/** Applies one consistent color-space and anisotropy policy to every asset. */
export function createTextureFilteringPlugin(): PlayerPlugin {
  const originals = new Map<Texture, TextureState>();
  // RL replays never hot-swap car skins/materials at runtime, so a mesh
  // tuned once never needs to be re-visited on later signature changes.
  const processed = new WeakSet<Mesh>();
  let resourceSignature = "";

  const tuneMaterial = (material: Material, maxAnisotropy: number) => {
    const textured = material as TexturedMaterial;
    const tune = (texture: Texture | null | undefined, colorSpace: string) => {
      if (!texture) return;
      if (!originals.has(texture)) {
        originals.set(texture, {
          anisotropy: texture.anisotropy,
          colorSpace: texture.colorSpace,
        });
      }
      tuneTexture(texture, colorSpace, maxAnisotropy);
    };
    for (const slot of COLOR_SLOTS) tune(textured[slot], SRGBColorSpace);
    for (const slot of DATA_SLOTS) tune(textured[slot], NoColorSpace);
  };

  const scan = (context: PlayerPluginContext | PlayerRenderContext) => {
    const maxAnisotropy = context.renderer.capabilities.getMaxAnisotropy();
    context.scene.traverse((object) => {
      if (!(object instanceof Mesh) || processed.has(object)) return;
      processed.add(object);
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of materials) tuneMaterial(material, maxAnisotropy);
    });
    context.container.dataset.textureFiltering = "anisotropic-srgb";
    context.container.dataset.textureAnisotropy = String(
      Math.max(1, Math.min(16, maxAnisotropy)),
    );
    context.container.dataset.filteredTextures = String(originals.size);
  };

  return {
    id: "texture-filtering",
    setup(context) {
      scan(context);
      resourceSignature = [
        context.renderer.info.memory.textures,
        context.renderer.info.memory.geometries,
      ].join(":");
    },
    beforeRender(context) {
      const nextSignature = [
        context.renderer.info.memory.textures,
        context.renderer.info.memory.geometries,
      ].join(":");
      if (resourceSignature === nextSignature) return;
      resourceSignature = nextSignature;
      scan(context);
    },
    teardown(context) {
      for (const [texture, state] of originals) {
        texture.anisotropy = state.anisotropy;
        texture.colorSpace = state.colorSpace;
        texture.needsUpdate = true;
      }
      originals.clear();
      resourceSignature = "";
      delete context.container.dataset.textureFiltering;
      delete context.container.dataset.textureAnisotropy;
      delete context.container.dataset.filteredTextures;
    },
  };
}
