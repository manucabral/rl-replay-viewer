import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";

const sourceRoot = resolve("src");
const sourceExtensions = new Set([".ts", ".tsx"]);
const violations = [];

function sourceFiles(directory) {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory()
      ? sourceFiles(path)
      : sourceExtensions.has(extname(path))
        ? [path]
        : [];
  });
}

function layerOf(path) {
  const relative = normalize(path).slice(sourceRoot.length + 1);
  return relative.split(/[\\/]/)[0];
}

for (const file of sourceFiles(sourceRoot)) {
  const owner = layerOf(file);
  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
    const imported = resolve(dirname(file), match[1]);
    const dependency = layerOf(imported);
    if (owner === "runtime" && ["app", "features"].includes(dependency)) {
      violations.push(`${file}: runtime cannot import ${dependency}`);
    }
    if (owner === "features" && dependency === "app") {
      violations.push(`${file}: features cannot import app`);
    }
  }
}

if (violations.length) {
  console.error(violations.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Architecture boundaries are valid.");
}
