import {
  AmbientLight,
  BoxGeometry,
  Color,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
  type Texture,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import type { LodLevel } from "./automaticLod";

export interface MaterialLodPlugin extends PlayerPlugin {
  setLevel: (level: LodLevel) => void;
  precompile: (renderer: WebGLRenderer) => Promise<number>;
}

type SourceMaterial = Material & {
  color?: Color;
  emissive?: Color;
  map?: Texture | null;
  alphaMap?: Texture | null;
  alphaTest?: number;
  opacity?: number;
  transparent?: boolean;
  side?: number;
  vertexColors?: boolean;
};

interface MaterialVariants {
  lambert: MeshLambertMaterial;
  basic: MeshBasicMaterial;
}

type MaterialKind = "original" | "lambert" | "basic";

export function carMaterialKindForDistance(
  level: LodLevel,
  distance: number,
  previous: MaterialKind = "original",
): MaterialKind {
  if (level === "extreme") return "basic";
  if (level === "high") {
    if (previous === "lambert") return distance < 3400 ? "original" : "lambert";
    return distance > 3800 ? "lambert" : "original";
  }
  if (level === "medium") {
    if (previous === "lambert") return distance < 1550 ? "original" : "lambert";
    return distance > 1950 ? "lambert" : "original";
  }
  if (previous === "basic") return distance < 1800 ? "lambert" : "basic";
  if (previous === "lambert") {
    if (distance > 2300) return "basic";
    return distance < 750 ? "original" : "lambert";
  }
  return distance > 1050 ? "lambert" : "original";
}

function baseParameters(material: SourceMaterial) {
  return {
    color: material.color?.clone(),
    map: material.map ?? null,
    alphaMap: material.alphaMap ?? null,
    alphaTest: material.alphaTest ?? 0,
    opacity: material.opacity ?? 1,
    transparent: material.transparent ?? false,
    side: material.side,
    vertexColors: material.vertexColors ?? false,
  };
}

function variantFor(
  material: Material,
  kind: "lambert" | "basic",
  variants: Map<Material, MaterialVariants>,
): Material {
  let cached = variants.get(material);
  if (!cached) {
    const source = material as SourceMaterial;
    const parameters = baseParameters(source);
    cached = {
      lambert: new MeshLambertMaterial({
        ...parameters,
        emissive: source.emissive?.clone(),
      }),
      basic: new MeshBasicMaterial(parameters),
    };
    cached.lambert.name = `${material.name || material.uuid}-lod-lambert`;
    cached.basic.name = `${material.name || material.uuid}-lod-basic`;
    variants.set(material, cached);
  }
  return cached[kind];
}

/**
 * Keeps original geometry and textures while switching expensive PBR shaders
 * to Lambert/Basic variants as load increases.
 */
export function createMaterialLodPlugin(): MaterialLodPlugin {
  let level: LodLevel = "high";
  let lastUpdateAt = Number.NEGATIVE_INFINITY;
  const originals = new Map<Mesh, Material | Material[]>();
  const variants = new Map<Material, MaterialVariants>();
  const carKinds = new WeakMap<object, MaterialKind>();
  let compiledVariantCount = 0;
  let warmupPromise: Promise<number> | null = null;

  const remember = (mesh: Mesh) => {
    if (!originals.has(mesh)) originals.set(mesh, mesh.material);
    return originals.get(mesh)!;
  };

  const convert = (
    original: Material | Material[],
    kind: "original" | "lambert" | "basic",
  ): Material | Material[] => {
    if (kind === "original") return original;
    if (Array.isArray(original)) {
      return original.map((material) => variantFor(material, kind, variants));
    }
    return variantFor(original, kind, variants);
  };

  const applyToMesh = (
    mesh: Mesh,
    kind: "original" | "lambert" | "basic",
  ) => {
    const next = convert(remember(mesh), kind);
    if (mesh.material !== next) mesh.material = next;
  };

  const update = (context: PlayerRenderContext) => {
    const now = performance.now();
    if (now - lastUpdateAt < 260) return;
    lastUpdateAt = now;

    for (const object of context.scene.children) {
      if (!(object instanceof Mesh) || !object.name.startsWith("stadium-batch-")) {
        continue;
      }
      applyToMesh(
        object,
        level === "high"
          ? "original"
          : level === "extreme" || level === "low"
            ? "basic"
            : "lambert",
      );
    }

    for (const car of context.cars) {
      if (!car.object3d) continue;
      const distance = context.camera.position.distanceTo(car.object3d.position);
      // Tightened from 2200/1400: switches to the cheaper shader a bit
      // closer to camera, trading a little PBR fidelity at mid-distance for
      // headroom — the camera is mostly tracking nearby action anyway.
      const kind = carMaterialKindForDistance(
        level,
        distance,
        carKinds.get(car.object3d) ?? "original",
      );
      if (carKinds.get(car.object3d) === kind) continue;
      carKinds.set(car.object3d, kind);
      car.object3d.traverse((child) => {
        if (child instanceof Mesh) applyToMesh(child, kind);
      });
    }
  };

  return {
    id: "material-lod",
    beforeRender: update,
    setLevel(nextLevel) {
      level = nextLevel;
      lastUpdateAt = Number.NEGATIVE_INFINITY;
    },
    async precompile(renderer) {
      if (warmupPromise) return warmupPromise;
      for (const material of originals.values()) {
        const sourceMaterials = Array.isArray(material) ? material : [material];
        for (const source of sourceMaterials) {
          variantFor(source, "lambert", variants);
          variantFor(source, "basic", variants);
        }
      }
      if (variants.size <= compiledVariantCount) return 0;
      const compileAsync = renderer.compileAsync?.bind(renderer);
      if (!compileAsync) return 0;

      warmupPromise = (async () => {
        const scene = new Scene();
        const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 10);
        camera.position.z = 4;
        scene.add(new AmbientLight(0xffffff, 2));
        const geometry = new BoxGeometry(0.5, 0.5, 0.5);
        let index = 0;
        for (const pair of variants.values()) {
          if (index >= compiledVariantCount) {
            const lambert = new Mesh(geometry, pair.lambert);
            const basic = new Mesh(geometry, pair.basic);
            lambert.position.x = (index % 6) * 0.6 - 1.5;
            basic.position.x = lambert.position.x;
            basic.position.y = 0.7;
            scene.add(lambert, basic);
          }
          index += 1;
        }
        try {
          await compileAsync(scene, camera);
          const compiled = variants.size - compiledVariantCount;
          compiledVariantCount = variants.size;
          return compiled * 2;
        } finally {
          geometry.dispose();
        }
      })().finally(() => {
        warmupPromise = null;
      });
      return warmupPromise;
    },
    teardown(_context: PlayerPluginContext) {
      for (const [mesh, material] of originals) mesh.material = material;
      originals.clear();
      for (const pair of variants.values()) {
        pair.lambert.dispose();
        pair.basic.dispose();
      }
      variants.clear();
      compiledVariantCount = 0;
    },
  };
}
