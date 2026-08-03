import {
  Mesh,
  MeshBasicMaterial,
  NoColorSpace,
  Scene,
  SRGBColorSpace,
  Texture,
} from "three";
import { describe, expect, it } from "vitest";
import {
  createTextureFilteringPlugin,
  tuneTexture,
} from "./textureFiltering";

describe("tuneTexture", () => {
  it("caps anisotropy and assigns the requested color space", () => {
    const texture = new Texture();
    expect(tuneTexture(texture, SRGBColorSpace, 32)).toBe(true);
    expect(texture.anisotropy).toBe(16);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(tuneTexture(texture, SRGBColorSpace, 32)).toBe(false);
  });

  it("keeps data textures out of display color conversion", () => {
    const texture = new Texture();
    tuneTexture(texture, NoColorSpace, 8);
    expect(texture.colorSpace).toBe(NoColorSpace);
    expect(texture.anisotropy).toBe(8);
  });

  it("rescans only after the renderer resource inventory changes", () => {
    const scene = new Scene();
    const first = new Texture();
    scene.add(new Mesh(undefined, new MeshBasicMaterial({ map: first })));
    const memory = { textures: 1, geometries: 1 };
    const context = {
      scene,
      container: document.createElement("div"),
      renderer: {
        capabilities: { getMaxAnisotropy: () => 8 },
        info: { memory },
      },
    } as never;
    const plugin = createTextureFilteringPlugin();
    plugin.setup?.(context);

    const second = new Texture();
    scene.add(new Mesh(undefined, new MeshBasicMaterial({ map: second })));
    plugin.beforeRender?.(context);
    expect(second.anisotropy).toBe(1);
    memory.textures = 2;
    memory.geometries = 2;
    plugin.beforeRender?.(context);
    expect(second.anisotropy).toBe(8);
  });
});
