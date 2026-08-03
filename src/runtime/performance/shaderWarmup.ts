import type { ReplayPlayer } from "@rlrml/player";
import type { MaterialLodPlugin } from "../../lib/materialLod";

export async function precompileReplayShaders(
  player: Pick<ReplayPlayer, "renderer" | "scene" | "camera">,
  materialPlugin?: Pick<MaterialLodPlugin, "precompile">,
  shouldContinue: () => boolean = () => true,
): Promise<"ready" | "unsupported" | "cancelled"> {
  await materialPlugin?.precompile(player.renderer);
  if (!shouldContinue()) return "cancelled";
  const compileAsync = player.renderer.compileAsync?.bind(player.renderer);
  if (!compileAsync) return "unsupported";
  await compileAsync(player.scene, player.camera);
  return shouldContinue() ? "ready" : "cancelled";
}
