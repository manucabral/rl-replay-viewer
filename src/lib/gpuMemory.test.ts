import {
  BoxGeometry,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  Scene,
} from "three";
import { describe, expect, it } from "vitest";
import { estimateSceneGpuBytes } from "./gpuMemory";

describe("estimateSceneGpuBytes", () => {
  it("counts unique geometry, textures and render targets", () => {
    const scene = new Scene();
    const geometry = new BoxGeometry(1, 1, 1);
    const texture = new DataTexture(new Uint8Array(16 * 16 * 4), 16, 16);
    const material = new MeshBasicMaterial({ map: texture });
    scene.add(new Mesh(geometry, material), new Mesh(geometry, material));
    expect(estimateSceneGpuBytes(scene, 2048)).toBeGreaterThan(2048);
  });
});
