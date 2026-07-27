import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const source = path.join(
  root,
  "node_modules",
  "@rlrml",
  "player",
  "public",
);
const target = path.join(root, "assets-optimized");
const basisSource = path.join(
  root,
  "node_modules",
  "three",
  "examples",
  "jsm",
  "libs",
  "basis",
);

await mkdir(target, { recursive: true });
// Generated KTX2 overrides already present in the target are never replaced.
await cp(source, target, {
  recursive: true,
  force: false,
  errorOnExist: false,
});
await cp(basisSource, path.join(target, "basis"), {
  recursive: true,
  force: true,
});
