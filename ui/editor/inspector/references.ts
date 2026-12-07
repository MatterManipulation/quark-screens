// A screen's reference pictures as the screen panel shows them: one row per state worth
// showing, one slot per mode, each slot the picture `look against` would use (refFor's rule),
// and the ops that pin one or take one away.
import type { Op } from "../../../src/model/edit.js";
import type { Asset, Screen } from "../../../src/model/types.js";

export type RefSource = "mode" | "state" | "screen";

export type RefSlot = {
  readonly mode: string;
  /** Where a picture pinned here goes: "state/mode". */
  readonly key: string;
  readonly asset?: string;
  /** Which entry gives the picture: this mode's own, the state's for every mode, or the screen's. */
  readonly from?: RefSource;
};

export type RefRow = {
  readonly state: string;
  readonly name: string;
  readonly slots: readonly RefSlot[];
};

function slotOf(screen: Screen, state: string, mode: string): RefSlot {
  const key = `${state}/${mode}`;
  const own = screen.refs?.[key];
  if (own) return { mode, key, asset: own, from: "mode" };
  const shared = screen.refs?.[state];
  if (shared) return { mode, key, asset: shared, from: "state" };
  if (state === "default" && screen.ref) return { mode, key, asset: screen.ref, from: "screen" };
  return { mode, key };
}

/** The modes a screen is seen in: its own fixed mode, else every mode of the file. */
export function screenModes(screen: Screen, modes: readonly string[]): readonly string[] {
  return screen.mode && modes.includes(screen.mode) ? [screen.mode] : modes;
}

/** Default, the state on show, and every state that has a picture, in the screen's order. */
export function refRows(
  screen: Screen,
  modes: readonly string[],
  shown: string | undefined,
): RefRow[] {
  const seen = screenModes(screen, modes);
  const current = shown && shown !== "default" ? shown : "default";
  const states = [
    { id: "default", name: "Default" },
    ...(screen.states ?? []).map((state) => ({ id: state.id, name: state.name })),
  ];
  return states
    .map((state) => ({
      state: state.id,
      name: state.name,
      slots: seen.map((mode) => slotOf(screen, state.id, mode)),
    }))
    .filter(
      (row) =>
        row.state === "default" ||
        row.state === current ||
        row.slots.some((slot) => slot.asset !== undefined),
    );
}

export type PinnedAsset = { readonly id: string } & Asset;

/** The picture joins the file's assets and pins to this state and mode alone. */
export function pinOps(screen: Screen, key: string, picture: PinnedAsset): Op[] {
  const { id, ...asset } = picture;
  return [
    { op: "asset", id, ...asset },
    { op: "screen", id: screen.id, refs: { [key]: id } },
  ];
}

/** Takes the slot's picture away where it is pinned; one for every mode goes from every mode. */
export function unpinOps(screen: Screen, row: RefRow, slot: RefSlot): Op[] | undefined {
  if (slot.from === "mode") return [{ op: "screen", id: screen.id, refs: { [slot.key]: null } }];
  if (slot.from === "state") return [{ op: "screen", id: screen.id, refs: { [row.state]: null } }];
  if (slot.from === "screen") return [{ op: "screen", id: screen.id, ref: null }];
  return undefined;
}

/** Words for a slot: "Default, light". */
export function slotWords(row: RefRow, slot: RefSlot): string {
  return `${row.name}, ${slot.mode}`;
}

/** The pictures a person may pin as references, by the name's ending, for the chooser. */
export const pictureExtensions = ["png", "jpg", "jpeg", "webp"] as const;

/** The project pictures a person may upload onto a picture layer (includes animated GIF and safe SVG). */
export const assetExtensions = ["png", "jpg", "jpeg", "webp", "gif", "svg"] as const;

/** All project assets the Assets panel accepts (pictures plus custom WOFF2 fonts). */
export const projectAssetExtensions = [...assetExtensions, "woff2"] as const;

/** Bytes as base64, in slices so a large picture never overflows the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/** A path's last part, the picture's name: "/home/mira/desk.png" → "desk.png". */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || "picture";
}
