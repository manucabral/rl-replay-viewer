import { useCallback, useEffect, useRef } from "react";

export function useHudActivity(
  stageRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wake = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || !enabled) return;
    stage.classList.remove("is-hud-idle");
    if (timerRef.current) globalThis.clearTimeout(timerRef.current);
    timerRef.current = globalThis.setTimeout(() => {
      if (!stage.matches(":focus-within")) stage.classList.add("is-hud-idle");
    }, 2800);
  }, [enabled, stageRef]);

  useEffect(() => {
    if (!enabled) return;
    wake();
    const stage = stageRef.current;
    if (!stage) return;
    const onActivity = () => wake();
    stage.addEventListener("pointermove", onActivity, { passive: true });
    stage.addEventListener("pointerdown", onActivity, { passive: true });
    stage.addEventListener("focusin", onActivity);
    return () => {
      stage.removeEventListener("pointermove", onActivity);
      stage.removeEventListener("pointerdown", onActivity);
      stage.removeEventListener("focusin", onActivity);
      if (timerRef.current) globalThis.clearTimeout(timerRef.current);
      timerRef.current = null;
      stage.classList.remove("is-hud-idle");
    };
  }, [enabled, stageRef, wake]);

  return wake;
}
