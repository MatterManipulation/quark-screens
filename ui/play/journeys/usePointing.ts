// While a journey plays back, the layer its next step presses is marked on the device, and
// the one it failed to press stays marked in the failure's colour.
import { type RefObject, useLayoutEffect } from "react";
import type { Replay } from "./useReplay.js";

export function usePointing(
  art: RefObject<HTMLElement | null>,
  step: string | undefined,
  playback: { readonly replay: Replay | undefined; readonly pointing: string | undefined },
) {
  const { replay, pointing } = playback;
  const tone =
    replay?.status === "failed" ? "fail" : replay?.status === "playing" ? "next" : undefined;
  useLayoutEffect(() => {
    const root = art.current;
    if (!root || !pointing || !tone || step === undefined) return;
    const layer = root.querySelector<HTMLElement>(`[data-layer="${CSS.escape(pointing)}"]`);
    if (!layer) return;
    layer.dataset.pointing = tone;
    return () => {
      delete layer.dataset.pointing;
    };
  }, [art, pointing, tone, step]);
}
