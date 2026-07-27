import { readFile, readdir } from "node:fs/promises";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packBinaryMotion } from "../src/lib/binaryMotion";

const DEFAULT_REPLAY_DIRECTORY =
  "C:\\Users\\nania\\OneDrive\\Documentos\\My Games\\Rocket League\\TAGame\\DemosEpic";

function installFileFetch() {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url =
      input instanceof URL
        ? input
        : new URL(typeof input === "string" ? input : input.url);
    if (url.protocol === "file:") {
      return new Response(await readFile(fileURLToPath(url)), {
        headers: { "content-type": "application/wasm" },
      });
    }
    return nativeFetch(input, init);
  };
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function resolveReplayPath(): Promise<string> {
  const supplied = process.argv[2];
  if (supplied) return supplied;
  const directory = process.env.RL_REPLAY_DIR ?? DEFAULT_REPLAY_DIRECTORY;
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`No existe la carpeta de replays: ${directory}`);
  }
  const name = (await readdir(directory))
    .filter((candidate) => /\.replay$/i.test(candidate))
    .sort()[0];
  if (!name) throw new Error(`No hay replays en ${directory}`);
  return path.join(directory, name);
}

installFileFetch();
const replayPath = await resolveReplayPath();
const bytes = new Uint8Array(await readFile(replayPath));
const subtrActor = await import("@rlrml/subtr-actor");
const { SubtrActorPlayer } = await import("@rlrml/player");
await subtrActor.default();

const startedAt = performance.now();
const rawBytes = subtrActor.get_replay_frames_data_json_with_progress(
  bytes,
  () => undefined,
  1000,
);
const raw = JSON.parse(new TextDecoder().decode(rawBytes));
const packed = packBinaryMotion(
  new SubtrActorPlayer(raw, { motionSmoothing: false }),
  raw.meta,
  rawBytes.byteLength,
);
const elapsed = performance.now() - startedAt;
const samples =
  packed.descriptor.ball.count +
  packed.descriptor.players.reduce(
    (total, player) => total + player.motion.count,
    0,
  );
const reduction =
  1 - packed.buffer.byteLength / Math.max(1, rawBytes.byteLength);

console.log(`Replay: ${path.basename(replayPath)}`);
console.log(`Muestras: ${samples.toLocaleString("es-AR")}`);
console.log(`JSON de frames: ${megabytes(rawBytes.byteLength)}`);
console.log(`Buffer Float32: ${megabytes(packed.buffer.byteLength)}`);
console.log(`Reducción transferida/cacheada: ${(reduction * 100).toFixed(1)}%`);
console.log(`Extracción + empaquetado: ${elapsed.toFixed(0)} ms`);
