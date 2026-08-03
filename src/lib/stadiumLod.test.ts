import { Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { describe, expect, it } from "vitest";
import { stadiumMaterialSignature, stadiumMeshVisible } from "./stadiumLod";

function mesh(name: string, transparent = false) {
  const result = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ transparent }),
  );
  result.name = name;
  return result;
}

describe("stadiumMeshVisible", () => {
  it("always preserves gameplay geometry", () => {
    expect(stadiumMeshVisible(mesh("Terrain_Field"), "minimal")).toBe(true);
    expect(stadiumMeshVisible(mesh("Goal_Cage"), "minimal")).toBe(true);
  });

  it("removes decorative and transparent meshes progressively", () => {
    expect(stadiumMeshVisible(mesh("AdvertStrip_Frame"), "reduced")).toBe(false);
    expect(stadiumMeshVisible(mesh("UpperGlass", true), "reduced")).toBe(true);
    expect(stadiumMeshVisible(mesh("UpperGlass", true), "minimal")).toBe(false);
  });
});

describe("stadiumMaterialSignature", () => {
  it("groups equivalent material instances but separates visual changes", () => {
    const first = new MeshBasicMaterial({ color: 0x44aa66 });
    const equivalent = new MeshBasicMaterial({ color: 0x44aa66 });
    const different = new MeshBasicMaterial({ color: 0xffaa66 });

    expect(stadiumMaterialSignature(first)).toBe(
      stadiumMaterialSignature(equivalent),
    );
    expect(stadiumMaterialSignature(first)).not.toBe(
      stadiumMaterialSignature(different),
    );
  });
});
