import {
  BoxGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
} from "three";
import type {
  PlayerPlugin,
  PlayerPluginContext,
  PlayerRenderContext,
} from "@rlrml/player";

export type LodLevel = "high" | "medium" | "low" | "extreme";

export interface AutomaticLodPlugin extends PlayerPlugin {
  setLevel: (level: LodLevel) => void;
  getLevel: () => LodLevel;
}

type CarActor = Object3D & {
  userData: {
    isCar?: boolean;
    team?: number;
  };
};

interface CarProxy {
  actorId: string;
  instance: number;
  mesh: InstancedMesh;
  wasVisible: boolean;
}

const hiddenMatrix = new Matrix4().makeScale(0.0001, 0.0001, 0.0001);
export const carProxyDistance: Record<LodLevel, number> = {
  high: Number.POSITIVE_INFINITY,
  // At these distances the body occupies only a few pixels. A shared
  // instanced silhouette avoids drawing every wheel/body sub-mesh.
  medium: 5200,
  low: 3300,
  extreme: 0,
};

/** Replaces cars with instanced proxies only in the explicit Extreme mode. */
export function createAutomaticLodPlugin(): AutomaticLodPlugin {
  let level: LodLevel = "high";
  let proxies: CarProxy[] = [];
  let meshes: InstancedMesh[] = [];
  let proxiesNeedClear = true;

  const setup = (context: PlayerPluginContext) => {
    const actorEntries = Object.entries(
      context.player.actorManager.actors as Record<string, CarActor>,
    ).filter(([, actor]) => actor.userData.isCar);

    const createTeamMesh = (team: number) => {
      const count = Math.max(
        1,
        actorEntries.filter(([, actor]) => (actor.userData.team ?? 0) === team)
          .length,
      );
      const mesh = new InstancedMesh(
        new BoxGeometry(118, 36, 84),
        new MeshBasicMaterial({ color: team === 0 ? 0x3399ff : 0xff5b24 }),
        count,
      );
      mesh.name = `lod-car-proxies-${team}`;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      context.scene.add(mesh);
      meshes.push(mesh);
      return mesh;
    };

    const teamMeshes = [createTeamMesh(0), createTeamMesh(1)];
    const teamIndices = [0, 0];
    proxies = actorEntries.map(([actorId, actor]) => {
      const team = actor.userData.team === 1 ? 1 : 0;
      const instance = teamIndices[team]++;
      teamMeshes[team].setMatrixAt(instance, hiddenMatrix);
      return {
        actorId,
        instance,
        mesh: teamMeshes[team],
        wasVisible: actor.visible,
      };
    });
    meshes.forEach((mesh) => {
      mesh.instanceMatrix.needsUpdate = true;
    });
    proxiesNeedClear = false;
  };

  const update = (context: PlayerRenderContext) => {
    const distance = carProxyDistance[level];
    const cameraPosition = context.camera.position;
    const actors = context.player.actorManager.actors as Record<string, CarActor>;
    if (distance === Number.POSITIVE_INFINITY) {
      if (!proxiesNeedClear) return;
      for (const proxy of proxies) {
        proxy.mesh.setMatrixAt(proxy.instance, hiddenMatrix);
      }
      meshes.forEach((mesh) => {
        mesh.instanceMatrix.needsUpdate = true;
      });
      proxiesNeedClear = false;
      return;
    }
    for (const proxy of proxies) {
      const actor = actors[proxy.actorId];
      if (!actor) {
        proxy.mesh.setMatrixAt(proxy.instance, hiddenMatrix);
        continue;
      }
      proxy.wasVisible = actor.visible;
      const simplified =
        actor.visible &&
        (distance === 0 ||
          (distance !== Number.POSITIVE_INFINITY &&
            actor.position.distanceTo(cameraPosition) > distance));
      if (simplified) {
        actor.updateMatrix();
        proxy.mesh.setMatrixAt(proxy.instance, actor.matrix);
        actor.visible = false;
      } else {
        proxy.mesh.setMatrixAt(proxy.instance, hiddenMatrix);
      }
    }
    meshes.forEach((mesh) => {
      mesh.instanceMatrix.needsUpdate = true;
    });
  };

  return {
    id: "automatic-lod",
    setup,
    beforeRender: update,
    setLevel(nextLevel) {
      if (level === nextLevel) return;
      level = nextLevel;
      if (nextLevel === "high") proxiesNeedClear = true;
    },
    getLevel() {
      return level;
    },
    teardown(context) {
      const actors = context.player.actorManager.actors as Record<string, CarActor>;
      proxies.forEach((proxy) => {
        const actor = actors[proxy.actorId];
        if (actor) actor.visible = proxy.wasVisible;
      });
      meshes.forEach((mesh) => {
        context.scene.remove(mesh);
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((material) => material.dispose());
        } else {
          mesh.material.dispose();
        }
      });
      proxies = [];
      meshes = [];
      proxiesNeedClear = true;
    },
  };
}
