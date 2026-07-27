import {
  DataTexture,
  DynamicDrawUsage,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  RedFormat,
  UnsignedByteType,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export interface ContactShadowsPlugin extends PlayerPlugin {
  setEnabled: (enabled: boolean) => void;
}

const helper = new Object3D();
const hidden = new Matrix4().makeScale(0.0001, 0.0001, 0.0001);

function radialTexture(size = 32) {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size * 2 - 1;
      const ny = (y + 0.5) / size * 2 - 1;
      const distance = Math.sqrt(nx * nx + ny * ny);
      data[y * size + x] = Math.round(
        255 * Math.max(0, 1 - distance) ** 1.8,
      );
    }
  }
  const texture = new DataTexture(
    data,
    size,
    size,
    RedFormat,
    UnsignedByteType,
  );
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * One instanced draw replaces the default dynamic shadow-map cost for cars and
 * ball. Height and camera distance only change instance scale.
 */
export function createContactShadowsPlugin(): ContactShadowsPlugin {
  let mesh: InstancedMesh | null = null;
  let texture: DataTexture | null = null;
  let enabled = true;
  let capacity = 0;

  return {
    id: "contact-shadows",
    setup(context: PlayerPluginContext) {
      capacity = Math.max(
        2,
        ((context.player.adapter as { playerList?: unknown[] }).playerList
          ?.length ?? 8) + 1,
      );
      texture = radialTexture();
      const material = new MeshBasicMaterial({
        color: 0x000000,
        alphaMap: texture,
        opacity: 0.46,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      mesh = new InstancedMesh(new PlaneGeometry(1, 1), material, capacity);
      mesh.name = "contact-shadows-instanced";
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      context.scene.add(mesh);
      context.container.dataset.contactShadows = "instanced";
      context.container.dataset.contactShadowDrawCalls = "1";
    },
    beforeRender(context: PlayerRenderContext) {
      if (!mesh) return;
      let index = 0;
      const setShadow = (
        object: Object3D | null,
        width: number,
        depth: number,
        maxHeight: number,
      ) => {
        if (!object || !object.visible || index >= capacity) return;
        const height = Math.max(0, object.position.y);
        const distance = context.camera.position.distanceTo(object.position);
        if (!enabled || height > maxHeight || distance > 5200) {
          mesh!.setMatrixAt(index, hidden);
          index += 1;
          return;
        }
        const heightScale = Math.max(0.24, 1 - height / maxHeight);
        helper.position.set(object.position.x, 3.5, object.position.z);
        helper.rotation.set(-Math.PI / 2, 0, 0);
        helper.scale.set(width * heightScale, depth * heightScale, 1);
        helper.updateMatrix();
        mesh!.setMatrixAt(index, helper.matrix);
        index += 1;
      };

      for (const car of context.cars) {
        setShadow(car.object3d, 175, 105, 1250);
      }
      setShadow(context.ball.object3d, 145, 145, 1900);
      while (index < capacity) {
        mesh.setMatrixAt(index, hidden);
        index += 1;
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = enabled;
    },
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      if (mesh) mesh.visible = enabled;
    },
    teardown(context: PlayerPluginContext) {
      if (mesh) {
        context.scene.remove(mesh);
        mesh.geometry.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material.dispose();
      }
      mesh = null;
      texture?.dispose();
      texture = null;
      delete context.container.dataset.contactShadows;
      delete context.container.dataset.contactShadowDrawCalls;
    },
  };
}
