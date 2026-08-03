import {
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";
import { parsePskxStaticMesh } from "./pskxStaticMesh";
import { invalidateReplayRender } from "./renderInvalidation";

const FIELD_ROOT = "models/stadium/mannfield/";
const OVERLAPPING_STOCK_FIELD_DETAIL =
  /^(?:Détail_Metal|Field_Mid_A|Terrain_Field(?:$|_))/i;

function resolveAssetUrl(
  path: string,
  base: string | URL | undefined,
): string {
  const root = new URL(String(base ?? "/"), window.location.href);
  const normalized = root.href.endsWith("/") ? root.href : `${root.href}/`;
  return new URL(path, normalized).href;
}

/**
 * Adds Rocket League's original Mannfield grass surface to the existing arena.
 * The current arena remains responsible for collision, glass, walls and goals.
 */
export function createRocketLeagueFieldPlugin(): PlayerPlugin {
  let field: Mesh | null = null;
  let texture: Texture | null = null;
  let disposed = false;
  let replacementReady = false;
  let scannedArenaMeshCount = -1;
  const hiddenStockDetails: Array<{ mesh: Mesh; visible: boolean }> = [];
  let hiddenStockDetailMeshes = new WeakSet<Mesh>();

  const hideStockDetails = (
    context: PlayerPluginContext | PlayerRenderContext,
  ) => {
    if (!replacementReady) return;
    const meshes = context.player.arenaManager.arenaMeshes as Mesh[];
    if (meshes.length === scannedArenaMeshCount) return;
    scannedArenaMeshCount = meshes.length;
    for (const mesh of meshes) {
      if (
        hiddenStockDetailMeshes.has(mesh) ||
        !OVERLAPPING_STOCK_FIELD_DETAIL.test(mesh.name)
      ) {
        continue;
      }
      hiddenStockDetailMeshes.add(mesh);
      hiddenStockDetails.push({ mesh, visible: mesh.visible });
      mesh.visible = false;
    }
    context.container.dataset.hiddenStockFieldDetails = String(
      hiddenStockDetails.length,
    );
  };

  return {
    id: "rocket-league-field",
    setup(context: PlayerPluginContext) {
      disposed = false;
      replacementReady = false;
      scannedArenaMeshCount = -1;
      hiddenStockDetails.length = 0;
      hiddenStockDetailMeshes = new WeakSet<Mesh>();
      const meshUrl = resolveAssetUrl(
        `${FIELD_ROOT}Grass_Base.pskx`,
        context.options.assetBase,
      );
      const textureUrl = resolveAssetUrl(
        `${FIELD_ROOT}FieldPattern_Classic_1x1.png`,
        context.options.assetBase,
      );

      const meshRequest = fetch(meshUrl).then(async (response) => {
        if (!response.ok) {
          throw new Error(`Field mesh request failed: ${response.status}`);
        }
        return response.arrayBuffer();
      });
      const textureRequest = new TextureLoader().loadAsync(textureUrl);

      void Promise.all([meshRequest, textureRequest])
        .then(([buffer, loadedTexture]) => {
          if (disposed) {
            loadedTexture.dispose();
            return;
          }
          const parsed = parsePskxStaticMesh(buffer);
          texture = loadedTexture;
          texture.name = "rocket-league-mannfield-field-pattern";
          texture.colorSpace = SRGBColorSpace;

          const materials = Array.from(
            { length: parsed.materialCount },
            (_, index) =>
              new MeshStandardMaterial({
                name: `rocket-league-mannfield-grass-${index}`,
                // The exported diffuse already contains the grass variation
                // and white markings. Tinting the whole sheet would also tint
                // those markings, unlike Rocket League's masked team shader.
                color: 0xffffff,
                map: texture,
                metalness: 0,
                roughness: 0.96,
              }),
          );
          field = new Mesh(parsed.geometry, materials);
          field.name = "rocket-league-mannfield-grass";
          field.position.y = 0.8;
          field.receiveShadow = true;
          field.castShadow = false;
          field.renderOrder = 0;
          context.scene.add(field);
          const arenaMeshes = context.player.arenaManager.arenaMeshes as Mesh[];
          arenaMeshes.push(field);
          replacementReady = true;
          hideStockDetails(context);
          context.container.dataset.stadiumFieldSource =
            "rocket-league-mannfield-static";
          invalidateReplayRender(context.container);
        })
        .catch((error: unknown) => {
          if (disposed) return;
          context.container.dataset.stadiumFieldSource = "fallback";
          console.warn("[RocketLeagueField] Original field unavailable.", error);
          invalidateReplayRender(context.container);
        });
    },
    beforeRender(context: PlayerRenderContext) {
      hideStockDetails(context);
    },
    teardown(context: PlayerPluginContext) {
      disposed = true;
      replacementReady = false;
      if (field) {
        context.scene.remove(field);
        const arenaMeshes = context.player.arenaManager.arenaMeshes as Mesh[];
        const index = arenaMeshes.indexOf(field);
        if (index >= 0) arenaMeshes.splice(index, 1);
        field.geometry.dispose();
        const materials = Array.isArray(field.material)
          ? field.material
          : [field.material];
        materials.forEach((material) => material.dispose());
      }
      texture?.dispose();
      for (const entry of hiddenStockDetails) {
        entry.mesh.visible = entry.visible;
      }
      hiddenStockDetails.length = 0;
      scannedArenaMeshCount = -1;
      field = null;
      texture = null;
      delete context.container.dataset.stadiumFieldSource;
      delete context.container.dataset.hiddenStockFieldDetails;
    },
  };
}
