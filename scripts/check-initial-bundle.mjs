import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

const distDirectory = resolve("dist");
const html = readFileSync(resolve(distDirectory, "index.html"), "utf8");
const assetPattern = /<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"[^>]*>/g;
const initialAssets = new Set();
const initialStyles = new Set();
let match;

while ((match = assetPattern.exec(html))) {
  const tag = match[0];
  const asset = match[1];
  if (asset.endsWith(".css") && /rel="stylesheet"/.test(tag)) {
    initialStyles.add(asset);
    continue;
  }
  if (!asset.endsWith(".js")) continue;
  if (tag.startsWith("<link") && !/rel="modulepreload"/.test(tag)) continue;
  initialAssets.add(asset);
  if (
    /rel="modulepreload"/.test(tag) &&
    /(three|replay-engine|rlrml)/i.test(asset)
  ) {
    throw new Error(`Heavy replay runtime was module-preloaded: ${asset}`);
  }
}

let gzipBytes = 0;
for (const asset of initialAssets) {
  const file = resolve(distDirectory, asset.replace(/^\//, ""));
  gzipBytes += gzipSync(readFileSync(file)).byteLength;
}

const limitBytes = 150 * 1024;
if (gzipBytes > limitBytes) {
  throw new Error(
    `Initial JavaScript is ${(gzipBytes / 1024).toFixed(1)} KB gzip; limit is 150 KB.`,
  );
}

let initialCssGzipBytes = 0;
for (const asset of initialStyles) {
  const file = resolve(distDirectory, asset.replace(/^\//, ""));
  initialCssGzipBytes += gzipSync(readFileSync(file)).byteLength;
}
const cssLimitBytes = 30 * 1024;
if (initialCssGzipBytes > cssLimitBytes) {
  throw new Error(
    `Initial CSS is ${(initialCssGzipBytes / 1024).toFixed(1)} KB gzip; limit is 30 KB.`,
  );
}

const builtAssets = readdirSync(resolve(distDirectory, "assets"));
const gzipBudget = (pattern, limitKb, label) => {
  const matches = builtAssets.filter((asset) => pattern.test(asset));
  const bytes = matches.reduce(
    (total, asset) =>
      total + gzipSync(readFileSync(resolve(distDirectory, "assets", asset))).byteLength,
    0,
  );
  if (bytes > limitKb * 1024) {
    throw new Error(
      `${label} is ${(bytes / 1024).toFixed(1)} KB gzip; limit is ${limitKb} KB.`,
    );
  }
  return { bytes, count: matches.length };
};

const runtime = gzipBudget(
  /^(?:replayRuntime|replayVisualPlugins)-.*\.js$/,
  360,
  "Deferred replay runtime",
);
const workers = gzipBudget(/replay\.worker-.*\.js$/, 300, "Replay worker");
const wasm = gzipBudget(/\.wasm$/, 1_700, "Replay WASM");

console.log(
  [
    `Initial JavaScript: ${(gzipBytes / 1024).toFixed(1)} KB gzip`,
    `initial CSS: ${(initialCssGzipBytes / 1024).toFixed(1)} KB gzip`,
    `runtime: ${(runtime.bytes / 1024).toFixed(1)} KB gzip`,
    `workers: ${(workers.bytes / 1024).toFixed(1)} KB gzip`,
    `WASM: ${(wasm.bytes / 1024).toFixed(1)} KB gzip`,
  ].join("; "),
);
