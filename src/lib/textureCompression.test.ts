import { describe, expect, it } from "vitest";
import { preferredGpuTextureFormat } from "./textureCompression";

describe("preferredGpuTextureFormat", () => {
  it("selects the strongest available native target", () => {
    expect(
      preferredGpuTextureFormat((name) =>
        ["WEBGL_compressed_texture_s3tc", "EXT_texture_compression_bptc"].includes(name),
      ),
    ).toBe("bptc");
    expect(preferredGpuTextureFormat(() => false)).toBe("rgba");
  });
});
