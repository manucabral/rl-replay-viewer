import { readdir, readFile } from "node:fs/promises";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

async function main() {
  const directory =
    process.argv[2] ?? process.env.RL_REPLAY_DIR ?? DEFAULT_REPLAY_DIRECTORY;
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(
      `No existe la carpeta de replays: ${directory}\n` +
        'Pasala como argumento: npm run validate:replays -- "C:\\ruta\\DemosEpic"',
    );
  }

  installFileFetch();
  const { loadReplayFromBytes } = await import("@rlrml/player");
  const names = (await readdir(directory))
    .filter((name) => /\.replay$/i.test(name))
    .sort();

  console.log(`Validando ${names.length} replays en ${directory}`);
  const failures: Array<{ name: string; error: string }> = [];
  let totalFrames = 0;
  const startedAt = performance.now();

  for (const [index, name] of names.entries()) {
    const replayStartedAt = performance.now();
    try {
      const bytes = new Uint8Array(await readFile(path.join(directory, name)));
      const { replay } = await loadReplayFromBytes(bytes, {
        useWorker: false,
        motionSmoothing: true,
      });
      totalFrames += replay.frameCount;
      const elapsed = ((performance.now() - replayStartedAt) / 1000).toFixed(1);
      console.log(
        `[${String(index + 1).padStart(2, "0")}/${names.length}] OK ${name} · ` +
          `${replay.frameCount} frames · ${replay.players.length} jugadores · ${elapsed}s`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push({ name, error: message });
      console.error(
        `[${String(index + 1).padStart(2, "0")}/${names.length}] ERROR ${name}: ${message}`,
      );
    }
  }

  const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `\nResultado: ${names.length - failures.length}/${names.length} compatibles · ` +
      `${totalFrames.toLocaleString("es-AR")} frames · ${elapsed}s`,
  );
  if (failures.length) {
    console.error(JSON.stringify(failures, null, 2));
    process.exitCode = 1;
  }
}

await main();
