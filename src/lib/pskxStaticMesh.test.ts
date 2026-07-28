import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parsePskxStaticMesh } from "./pskxStaticMesh";

describe("PSKX static mesh parser", () => {
  it("loads the extracted Mannfield grass mesh in replay coordinates", () => {
    const file = readFileSync(
      path.join(
        process.cwd(),
        "assets",
        "models",
        "stadium",
        "mannfield",
        "Grass_Base.pskx",
      ),
    );
    const buffer = file.buffer.slice(
      file.byteOffset,
      file.byteOffset + file.byteLength,
    );
    const parsed = parsePskxStaticMesh(buffer);
    const bounds = parsed.geometry.boundingBox!;

    expect(parsed.materialCount).toBe(2);
    expect(parsed.geometry.getAttribute("position").count).toBe(1453);
    expect(parsed.geometry.index?.count).toBe(7560);
    expect(bounds.max.x - bounds.min.x).toBeCloseTo(7612, 0);
    expect(bounds.max.z - bounds.min.z).toBeCloseTo(11520, 0);
    expect(bounds.max.y - bounds.min.y).toBeLessThan(17);

    parsed.geometry.dispose();
  });
});
