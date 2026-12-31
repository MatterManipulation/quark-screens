// What a card in a chat draws at rest: one screen, those beneath it and the components, motions
// and pictures they use, so a card doesn't fetch the whole design for one picture.
import { allScreens, screenById } from "./edit.js";
import { withLibraries } from "./library-view.js";
import { partsOf } from "./parts.js";
import type { DesignFile, Screen } from "./types.js";
import { screensBeneath } from "./under.js";

/** What every screen draws from beside its own layers; the pages only reach it through `under`.
 * The one list of it: `Art` can read nothing else, and `drawnOf` must give all of it. */
export const drawnFrom = [
  "tokens",
  "components",
  "motions",
  "libraries",
  "breakpoints",
  "data",
  "assets",
] as const satisfies readonly (keyof DesignFile)[];

/** What drawing reads of a design. Without its `format` it is none: no save accepts one. */
export type Drawn = Pick<DesignFile, "pages" | (typeof drawnFrom)[number]>;

/** What a design's screens are called, page by page. */
export type Names = {
  readonly pages: readonly {
    readonly name: string;
    readonly screens: readonly Pick<Screen, "id" | "name">[];
  }[];
};

/** Adds every string in `value`: each ID it names is among them, whatever field names it. */
function strings(value: unknown, into: Set<string>) {
  if (typeof value === "string") into.add(value);
  else if (typeof value === "object" && value !== null)
    for (const item of Object.values(value)) strings(item, into);
}

const only = <T>(from: Readonly<Record<string, T>> = {}, keep: (id: string, item: T) => boolean) =>
  Object.fromEntries(Object.entries(from).filter(([id, item]) => keep(id, item)));

/** What `doc` draws `screen` from, that screen first; the file's first screen when it has none
 * by that ID. A library's parts are laid in as the file's own, as drawing reads them. */
function drawnOf(doc: DesignFile, screen: string | undefined): Drawn {
  const { tokens, components, motions, breakpoints, data, assets } = withLibraries(doc);
  const shown = (screen && screenById(doc, screen)) || allScreens(doc)[0];
  const screens = shown ? [shown, ...screensBeneath(doc, shown)] : [];
  const named = new Set<string>();
  strings(screens, named);
  // A set goes on to what is added while it is walked: components inside components.
  for (const id of named)
    if (components && Object.hasOwn(components, id)) strings(components[id], named);
  return {
    pages: [{ id: "still", name: "", screens }],
    tokens,
    components: only(components, (id) => named.has(id)),
    motions: only(motions, (id) => named.has(id)),
    breakpoints,
    data,
    // Tokens name fonts by family, so every font comes along.
    assets: only(assets, (id, { type }) => named.has(id) || type === "font/woff2"),
  } satisfies { [Part in Exclude<keyof Drawn, "libraries">]: Drawn[Part] };
}

/** A still of `screen` as it travels, with the names of all the file's screens to switch to. */
export function stillOf(doc: DesignFile, screen: string | undefined) {
  const pages = doc.pages.map((page) => ({
    name: page.name,
    screens: page.screens.map(({ id, name }) => ({ id, name })),
  }));
  const names: Names = { pages };
  return { drawn: partsOf(drawnOf(doc, screen)), names: JSON.stringify(names) };
}
