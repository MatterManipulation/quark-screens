// The playing screen stays mounted while only its state changes, so a canvas layer keeps its
// sandbox and morphs to the new state's params (galaxy → black hole) instead of starting over.
// A new screen (or a revisit after another) mounts afresh, which plays its enter transition;
// a state change on the same screen replays the enter animation on the mounted one instead.
import { type RefObject, useLayoutEffect, useRef } from "react";

/** Player's own enter keyframes (play.css), the ones a step replays. */
const enterAnimation = /^screens-(fade|push|push-back|sheet|modal)-in$/;

/** The step key the current screen was arrived at with; the same while only its state changes.
 * A restart (a new `restarts` count) arrives afresh even on the screen already shown, so its
 * scroll, focus and typed text start over. */
export function useArrivalKey(
  screen: string | undefined,
  stepKey: string | undefined,
  restarts = 0,
): string | undefined {
  const arrival = useRef<
    { readonly screen: string; readonly key: string; readonly restarts: number } | undefined
  >(undefined);
  if (screen === undefined || stepKey === undefined) {
    arrival.current = undefined;
    return stepKey;
  }
  if (arrival.current?.screen !== screen || arrival.current.restarts !== restarts)
    arrival.current = { screen, key: stepKey, restarts };
  return arrival.current.key;
}

/** On a new step drawn into the same mounted screen, its enter animations play again. */
export function useReplayEnter(
  holder: RefObject<HTMLElement | null>,
  stepKey: string | undefined,
  mountedKey: string | undefined,
): void {
  const last = useRef<{ readonly step?: string; readonly mounted?: string }>({});
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { step: stepKey, mounted: mountedKey };
    if (stepKey === undefined || was.step === undefined || was.step === stepKey) return;
    if (was.mounted !== mountedKey) return;
    const el = holder.current;
    if (!el || typeof el.getAnimations !== "function") return;
    for (const animation of el.getAnimations({ subtree: true })) {
      const name = (animation as Animation & { readonly animationName?: string }).animationName;
      if (typeof name !== "string" || !enterAnimation.test(name)) continue;
      animation.cancel();
      animation.play();
    }
  }, [holder, stepKey, mountedKey]);
}
