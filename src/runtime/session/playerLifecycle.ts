import type { ReplayPlayer } from "@rlrml/player";
import type { PlayerPerformanceController } from "../performance/types";

interface ReplayPlayerLifecycleRefs {
  player: React.MutableRefObject<ReplayPlayer | null>;
  mutation: React.MutableRefObject<Promise<unknown>>;
  unsubscribe: React.MutableRefObject<(() => void) | null>;
  performanceController: React.MutableRefObject<PlayerPerformanceController | null>;
  viewport: React.RefObject<HTMLDivElement | null>;
}

export function clearReplayViewport(viewport: HTMLDivElement | null): void {
  if (!viewport) return;
  viewport.replaceChildren();
  delete viewport.dataset.motionFormat;
  delete viewport.dataset.motionBytes;
  delete viewport.dataset.motionSamples;
  delete viewport.dataset.motionSourceBytes;
  delete viewport.dataset.cameraLookSamples;
  delete viewport.dataset.loadTotalMs;
  delete viewport.dataset.loadParseMs;
  delete viewport.dataset.loadMountMs;
  delete viewport.dataset.loadSource;
  delete viewport.dataset.loadHeapDeltaBytes;
  delete viewport.dataset.visualEnhancementMs;
  delete viewport.dataset.visualEnhancementError;
  delete viewport.dataset.renderProfile;
}

export function enqueuePlayerMutation<T>(
  mutationRef: React.MutableRefObject<Promise<unknown>>,
  operation: () => T | Promise<T>,
): Promise<T> {
  const mutation = mutationRef.current.catch(() => {}).then(operation);
  mutationRef.current = mutation;
  return mutation;
}

export async function disposeReplayPlayer({
  player,
  mutation,
  unsubscribe,
  performanceController,
  viewport,
}: ReplayPlayerLifecycleRefs): Promise<void> {
  unsubscribe.current?.();
  unsubscribe.current = null;
  await enqueuePlayerMutation(mutation, () => {
    const currentPlayer = player.current;
    performanceController.current?.dispose();
    performanceController.current = null;
    if (currentPlayer && player.current === currentPlayer) {
      currentPlayer.destroy();
      player.current = null;
    }
    clearReplayViewport(viewport.current);
  });
}
