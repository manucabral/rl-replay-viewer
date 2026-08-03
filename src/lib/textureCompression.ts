import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlayerPlugin, PlayerPluginContext } from "@rlrml/player";

type LoaderOwner = {
  gltfLoader?: GLTFLoader;
};

export function preferredGpuTextureFormat(
  hasExtension: (name: string) => boolean,
): "astc" | "bptc" | "etc2" | "s3tc" | "rgba" {
  if (hasExtension("WEBGL_compressed_texture_astc")) return "astc";
  if (hasExtension("EXT_texture_compression_bptc")) return "bptc";
  if (hasExtension("WEBGL_compressed_texture_etc")) return "etc2";
  if (hasExtension("WEBGL_compressed_texture_s3tc")) return "s3tc";
  return "rgba";
}

function assetUrl(base: string | URL | undefined, path: string) {
  const raw = String(base ?? "/");
  return `${raw.endsWith("/") ? raw : `${raw}/`}${path}`;
}

/**
 * Enables GPU-native KTX2 textures for the asynchronous car and arena loaders.
 * The worker count is deliberately capped to avoid CPU spikes during replay
 * parsing and model upload.
 */
export function createTextureCompressionPlugin(): PlayerPlugin {
  let loader: KTX2Loader | null = null;

  return {
    id: "ktx2-texture-compression",
    setup(context: PlayerPluginContext) {
      try {
        loader = new KTX2Loader()
          .setTranscoderPath(assetUrl(context.options.assetBase, "basis/"))
          .setWorkerLimit(1)
          .detectSupport(context.renderer);
        const actorManager = context.player.actorManager as {
          carModelLoader?: LoaderOwner;
        };
        const arenaManager = context.player.arenaManager as LoaderOwner;
        actorManager.carModelLoader?.gltfLoader?.setKTX2Loader(loader);
        arenaManager.gltfLoader?.setKTX2Loader(loader);
        // This reports loader capability only. Actual compressed texture use is
        // counted later by carPbrMaterials after assets have decoded.
        context.container.dataset.textureCompression = "ktx2-loader-ready";
        context.container.dataset.textureTranscoderWorkers = "1";
        context.container.dataset.textureCompressionTarget =
          preferredGpuTextureFormat((name) =>
            context.renderer.extensions.has(name),
          );
      } catch {
        context.container.dataset.textureCompression = "png-fallback";
      }
    },
    teardown(context: PlayerPluginContext) {
      loader?.dispose();
      loader = null;
      delete context.container.dataset.textureCompression;
      delete context.container.dataset.textureTranscoderWorkers;
      delete context.container.dataset.textureCompressionTarget;
    },
  };
}
