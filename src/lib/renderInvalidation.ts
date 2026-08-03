export const INVALIDATE_RENDER_EVENT = "replay-invalidate-render";

/** Requests one frame from the performance controller while playback is idle. */
export function invalidateReplayRender(container: HTMLElement): void {
  container.dispatchEvent(new Event(INVALIDATE_RENDER_EVENT));
}
