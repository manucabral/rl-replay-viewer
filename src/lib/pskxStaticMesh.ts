import {
  BufferGeometry,
  Float32BufferAttribute,
} from "three";

interface PskxChunk {
  offset: number;
  size: number;
  count: number;
}

export interface ParsedPskxStaticMesh {
  geometry: BufferGeometry;
  materialCount: number;
}

const HEADER_SIZE = 32;

function readChunkId(bytes: Uint8Array, offset: number): string {
  let end = offset;
  while (end < offset + 20 && bytes[end] !== 0) end += 1;
  return new TextDecoder("ascii").decode(bytes.subarray(offset, end));
}

function readChunks(buffer: ArrayBuffer): Map<string, PskxChunk> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const chunks = new Map<string, PskxChunk>();
  let offset = 0;

  while (offset + HEADER_SIZE <= buffer.byteLength) {
    const id = readChunkId(bytes, offset);
    const size = view.getInt32(offset + 24, true);
    const count = view.getInt32(offset + 28, true);
    const dataOffset = offset + HEADER_SIZE;
    const byteLength = size * count;
    if (size < 0 || count < 0 || dataOffset + byteLength > buffer.byteLength) {
      throw new Error(`Invalid PSKX chunk ${id || "unknown"}.`);
    }
    chunks.set(id, { offset: dataOffset, size, count });
    offset = dataOffset + byteLength;
  }

  return chunks;
}

/**
 * Converts UModel's ActorX PSKX static-mesh export into Three.js geometry.
 * Rocket League/UE3 is Z-up; the replay renderer is Y-up, hence X/Z/Y.
 */
export function parsePskxStaticMesh(
  buffer: ArrayBuffer,
): ParsedPskxStaticMesh {
  const view = new DataView(buffer);
  const chunks = readChunks(buffer);
  const points = chunks.get("PNTS0000");
  const wedges = chunks.get("VTXW0000");
  const faces = chunks.get("FACE0000") ?? chunks.get("FACE3200");
  const materials = chunks.get("MATT0000");

  if (!points || points.size < 12 || !wedges || wedges.size < 16 || !faces) {
    throw new Error("PSKX mesh is missing points, wedges, or faces.");
  }

  const positions = new Float32Array(wedges.count * 3);
  const uvs = new Float32Array(wedges.count * 2);
  for (let index = 0; index < wedges.count; index += 1) {
    const wedgeOffset = wedges.offset + index * wedges.size;
    const pointIndex = view.getInt32(wedgeOffset, true) & 0xffff;
    if (pointIndex >= points.count) {
      throw new Error(`PSKX wedge references invalid point ${pointIndex}.`);
    }
    const pointOffset = points.offset + pointIndex * points.size;
    positions[index * 3] = view.getFloat32(pointOffset, true);
    positions[index * 3 + 1] = view.getFloat32(pointOffset + 8, true);
    positions[index * 3 + 2] = view.getFloat32(pointOffset + 4, true);
    uvs[index * 2] = view.getFloat32(wedgeOffset + 4, true);
    uvs[index * 2 + 1] = view.getFloat32(wedgeOffset + 8, true);
  }

  const uses32BitFaces = faces.size >= 18;
  const indices =
    wedges.count > 65_535
      ? new Uint32Array(faces.count * 3)
      : new Uint16Array(faces.count * 3);
  const groups: Array<{ start: number; count: number; materialIndex: number }> =
    [];
  let activeMaterial = -1;

  for (let faceIndex = 0; faceIndex < faces.count; faceIndex += 1) {
    const faceOffset = faces.offset + faceIndex * faces.size;
    const a = uses32BitFaces
      ? view.getUint32(faceOffset, true)
      : view.getUint16(faceOffset, true);
    const b = uses32BitFaces
      ? view.getUint32(faceOffset + 4, true)
      : view.getUint16(faceOffset + 2, true);
    const c = uses32BitFaces
      ? view.getUint32(faceOffset + 8, true)
      : view.getUint16(faceOffset + 4, true);
    const materialIndex = view.getUint8(
      faceOffset + (uses32BitFaces ? 12 : 6),
    );
    if (a >= wedges.count || b >= wedges.count || c >= wedges.count) {
      throw new Error("PSKX face references an invalid wedge.");
    }

    // Swapping UE Y/Z changes handedness, so reverse the winding as well.
    indices[faceIndex * 3] = a;
    indices[faceIndex * 3 + 1] = c;
    indices[faceIndex * 3 + 2] = b;

    if (materialIndex !== activeMaterial) {
      groups.push({
        start: faceIndex * 3,
        count: 3,
        materialIndex,
      });
      activeMaterial = materialIndex;
    } else {
      groups[groups.length - 1].count += 3;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(Array.from(indices));
  for (const group of groups) {
    geometry.addGroup(group.start, group.count, group.materialIndex);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return {
    geometry,
    materialCount: Math.max(1, materials?.count ?? 1),
  };
}
