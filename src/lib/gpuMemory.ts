import type {
  BufferGeometry,
  Material,
  Object3D,
  Texture,
} from "three";

type RenderObject = Object3D & {
  geometry?: BufferGeometry;
  material?: Material | Material[];
};

function textureBytes(texture: Texture): number {
  const image = texture.image as
    | { width?: number; height?: number; byteLength?: number }
    | undefined;
  if (image?.byteLength) return image.byteLength;
  const width = Number(image?.width ?? 0);
  const height = Number(image?.height ?? 0);
  if (!width || !height) return 0;
  return width * height * 4 * (texture.generateMipmaps ? 4 / 3 : 1);
}

export function estimateSceneGpuBytes(
  scene: Object3D,
  renderTargetBytes = 0,
): number {
  const geometries = new Set<BufferGeometry>();
  const textures = new Set<Texture>();
  scene.traverse((candidate) => {
    const object = candidate as RenderObject;
    if (object.geometry) geometries.add(object.geometry);
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (
          value &&
          typeof value === "object" &&
          (value as { isTexture?: boolean }).isTexture
        ) {
          textures.add(value as Texture);
        }
      }
    }
  });
  let bytes = renderTargetBytes;
  for (const geometry of geometries) {
    for (const attribute of Object.values(geometry.attributes)) {
      bytes += attribute.array.byteLength;
    }
    bytes += geometry.index?.array.byteLength ?? 0;
  }
  for (const texture of textures) bytes += textureBytes(texture);
  return Math.round(bytes);
}
