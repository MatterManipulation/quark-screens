// The quark's own clipboard: one copy of layers and one of a look, shared by every Screens
// window on the page, so a paste reaches another screen or file. The system clipboard
// carries the words and a stamp that says the copy here is still the latest.
import { useSyncExternalStore } from "react";
import type { LayersClip, StyleClip } from "./clip.js";

export const clipType = "application/x-matter-screens";

let layers: LayersClip | undefined;
let style: StyleClip | undefined;
let made = 0;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

export const clipboard = {
  layers: (): LayersClip | undefined => layers,
  style: (): StyleClip | undefined => style,
  keepLayers: (clip: LayersClip): void => {
    layers = clip;
    tell();
  },
  keepStyle: (clip: StyleClip): void => {
    style = clip;
    tell();
  },
  /** A stamp no earlier copy on this page used. */
  stamp: (): string => `${Date.now().toString(36)}-${(made++).toString(36)}`,
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const heldNow = () => (layers ? 1 : 0) + (style ? 2 : 0);

/** What the clipboard holds, redrawn when any window copies. */
export function useClipboardHeld(): { readonly layers: boolean; readonly style: boolean } {
  const held = useSyncExternalStore(subscribe, heldNow, heldNow);
  return { layers: (held & 1) === 1, style: (held & 2) === 2 };
}
