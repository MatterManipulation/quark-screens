// A picture layer's `src`: one picture ID, or one per mode ({ "light": id, "dark": id }) for
// art whose colours differ by mode. Every renderer draws the mode's picture through here.
import type { PictureByMode } from "./types.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isPictureByMode(value: unknown): value is PictureByMode {
  return record(value) && Object.values(value).every((id) => typeof id === "string");
}

/** The picture a `src` draws in a mode: that mode's own, else the file's first mode's. */
export function pictureIn(
  src: unknown,
  mode: string,
  modes: readonly string[],
): string | undefined {
  if (typeof src === "string") return src;
  if (!isPictureByMode(src)) return undefined;
  return src[mode] ?? src[modes[0] ?? ""];
}

/** Every picture ID a `src` names, in its order. */
export function pictureIds(src: unknown): readonly string[] {
  if (typeof src === "string") return [src];
  return isPictureByMode(src) ? [...new Set(Object.values(src))] : [];
}

/** What is wrong with a per-mode `src` against the file's modes, like a token's modes. */
export function pictureModesProblem(
  src: PictureByMode,
  modes: readonly string[],
): string | undefined {
  const unknown = Object.keys(src).find((mode) => !modes.includes(mode));
  if (unknown !== undefined)
    return `src: ${unknown} isn't one of the file's modes (${modes.join(", ")}).`;
  const first = modes[0];
  if (first !== undefined && src[first] === undefined)
    return `src: give a picture for ${first}, the first mode; a mode without its own draws it.`;
}

/** One picture → the same picture in every mode, so turning per-mode on changes nothing drawn. */
export function splitByMode(src: unknown, modes: readonly string[]): PictureByMode | undefined {
  if (isPictureByMode(src)) return src;
  if (typeof src !== "string") return undefined;
  return Object.fromEntries(modes.map((mode) => [mode, src]));
}

/** A picture per mode → the first mode's picture alone. */
export function joinModes(src: unknown, modes: readonly string[]): string | undefined {
  return pictureIn(src, modes[0] ?? "", modes);
}

/**
 * The `src` after one mode's picture is picked (an empty ID clears it): a later mode then
 * draws the first mode's; clearing the first mode clears the picture.
 */
export function withModePicture(
  src: unknown,
  mode: string,
  id: string,
  modes: readonly string[],
): PictureByMode | null {
  const own = splitByMode(src, modes) ?? {};
  if (!id && mode === modes[0]) return null;
  const merged: Record<string, string | undefined> = { ...own, [mode]: id || undefined };
  // In the file's mode order, as the tokens panel lists them.
  return Object.fromEntries(
    modes.flatMap((item) => (merged[item] ? [[item, merged[item]]] : [])),
  ) as PictureByMode;
}
