// What a part of a file points at: the tokens, components, motions and pictures (fonts by family
// included) anything inside it names. Partial Keep reads it for what a part needs; libraries
// read it for what a snapshot carries and what an unlink would strand.
import { customFontFamily } from "./font-meta.js";
import type { DesignFile } from "./types.js";

export type Refs = {
  tokens: Set<string>;
  components: Set<string>;
  pictures: Set<string>;
  motions: Set<string>;
};

const tokenRefs = /\{([^{}]+)\}/g;

/** Tokens, components, motions and pictures anything in `value` points at, against `file`'s pictures. */
export function refsIn(value: unknown, file: Pick<DesignFile, "assets">): Refs {
  const refs: Refs = {
    tokens: new Set(),
    components: new Set(),
    pictures: new Set(),
    motions: new Set(),
  };
  const assets = file.assets ?? {};
  const fontsByFamily = new Map<string, string[]>();
  for (const [id, asset] of Object.entries(assets)) {
    if (asset.type !== "font/woff2") continue;
    const fam = customFontFamily(asset);
    fontsByFamily.set(fam, [...(fontsByFamily.get(fam) ?? []), id]);
  }
  const addFont = (family: unknown) => {
    if (typeof family !== "string") return;
    for (const id of fontsByFamily.get(family) ?? []) refs.pictures.add(id);
  };
  const walk = (item: unknown) => {
    if (typeof item === "string") {
      for (const match of item.matchAll(tokenRefs)) refs.tokens.add(match[1] ?? "");
      if (Object.hasOwn(assets, item)) refs.pictures.add(item);
    } else if (Array.isArray(item)) for (const inner of item) walk(inner);
    else if (typeof item === "object" && item !== null) {
      const record = item as Record<string, unknown>;
      if (record.type === "instance" && typeof record.of === "string")
        refs.components.add(record.of);
      if (record.type === "canvas" && typeof record.motion === "string")
        refs.motions.add(record.motion);
      if (typeof record.family === "string") addFont(record.family);
      if (record.type === "fontFamily") {
        addFont(record.value);
        if (record.modes && typeof record.modes === "object")
          for (const val of Object.values(record.modes as Record<string, unknown>)) addFont(val);
      }
      for (const inner of Object.values(record)) walk(inner);
    }
  };
  walk(value);
  return refs;
}
