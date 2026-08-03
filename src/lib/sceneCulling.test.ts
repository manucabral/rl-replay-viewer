import { BufferGeometry, Line, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { canPrepareCullingBounds } from "./sceneCulling";

describe("canPrepareCullingBounds", () => {
  it("respects objects RLRML deliberately excluded from culling", () => {
    const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    expect(canPrepareCullingBounds(mesh)).toBe(true);
    mesh.frustumCulled = false;
    expect(canPrepareCullingBounds(mesh)).toBe(false);
    expect(canPrepareCullingBounds(new Line(new BufferGeometry()))).toBe(false);
  });
});
