import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlayerPlugin, PlayerPluginContext } from "@rlrml/player";

type LoaderOwner = {
  gltfLoader?: GLTFLoader;
};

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
        context.container.dataset.textureCompression = "ktx2";
        context.container.dataset.textureTranscoderWorkers = "1";
      } catch {
        context.container.dataset.textureCompression = "png-fallback";
      }
    },
    teardown(context: PlayerPluginContext) {
      loader?.dispose();
      loader = null;
      delete context.container.dataset.textureCompression;
      delete context.container.dataset.textureTranscoderWorkers;
    },
  };
}
