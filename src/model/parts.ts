// A design in parts, as it travels: one JSON text for each screen, each component, its own or a
// linked library's, and each other top-level key, so a change sends only the parts it touched.
// Four parts say what goes where: `keys`, the file's own keys in order; `pages`, each page with
// its screens' IDs; `components`, the components' IDs in order; `libraries`, each library with its
// components' IDs. A part none of them names is not in the design, so taking a screen, a component
// or a key out sends no more than that.
import { like } from "./like.js";
import type { Drawn } from "./still.js";
import type { Components, DesignFile, LinkedLibrary, Page } from "./types.js";

/** JSON texts by part: `keys`, `pages`, `tokens`…, `screen:<id>`, `component:<id>` and
 * `library:<kit>/<id>`. */
export type Parts = Readonly<Record<string, string>>;
type Values = Readonly<Record<string, unknown>>;
type PageOrder = Omit<Page, "screens"> & { readonly screens: readonly string[] };
type LibraryOrder = Omit<LinkedLibrary, "components"> & { readonly components?: readonly string[] };

const screenPart = (id: string) => `screen:${id}`;
const componentPart = (id: string) => `component:${id}`;
const libraryPart = (kit: string) => (id: string) => `library:${kit}/${id}`;

const each = <A, B>(from: Readonly<Record<string, A>>, to: (value: A, part: string) => B) =>
  Object.fromEntries(Object.entries(from).map(([part, value]) => [part, to(value, part)]));

/** Each of a set's components as a part of its own. */
const apart = (set: Components = {}, part: (id: string) => string): Values =>
  Object.fromEntries(Object.entries(set).map(([id, component]) => [part(id), component]));

function split(doc: Drawn): Values {
  const own = Object.entries(doc).filter(([, value]) => value !== undefined);
  return {
    ...Object.fromEntries(own),
    keys: own.map(([key]) => key),
    pages: doc.pages.map((page) => ({ ...page, screens: page.screens.map(({ id }) => id) })),
    ...Object.fromEntries(
      doc.pages.flatMap((page) => page.screens.map((screen) => [screenPart(screen.id), screen])),
    ),
    ...(doc.components && {
      components: Object.keys(doc.components),
      ...apart(doc.components, componentPart),
    }),
    ...(doc.libraries && {
      libraries: each(doc.libraries, (library) =>
        library.components ? { ...library, components: Object.keys(library.components) } : library,
      ),
      ...Object.assign(
        {},
        ...Object.entries(doc.libraries).map(([kit, { components }]) =>
          apart(components, libraryPart(kit)),
        ),
      ),
    }),
  };
}

/** The design `values` make. Its components, and its libraries, are `held`'s very object when none
 * changed: what was drawn or counted for them is kept by that object. */
function join(values: Values, held?: DesignFile): DesignFile {
  const pages = (values.pages as readonly PageOrder[]).map((page) => ({
    ...page,
    screens: page.screens.map((id) => values[screenPart(id)]),
  }));
  const together = (ids: readonly string[], part: (id: string) => string) =>
    Object.fromEntries(ids.map((id) => [id, values[part(id)]]));
  const own = values.components as readonly string[] | undefined;
  const components = own && like(held?.components, together(own, componentPart));
  const linked = values.libraries as Readonly<Record<string, LibraryOrder>> | undefined;
  const libraries =
    linked &&
    like(
      held?.libraries,
      each(linked, (library, kit) =>
        library.components
          ? { ...library, components: together(library.components, libraryPart(kit)) }
          : library,
      ),
    );
  const whole: Values = { ...values, pages, components, libraries };
  const keys = values.keys as readonly string[];
  return Object.fromEntries(keys.map((key) => [key, whole[key]])) as DesignFile;
}

export const partsOf = (doc: Drawn): Parts => each(split(doc), (value) => JSON.stringify(value));

/** The parts of `next` that `base` doesn't have the same. */
export function patchOf(base: DesignFile, next: DesignFile): Parts {
  const before = split(base);
  const changed: Record<string, string> = {};
  for (const [part, value] of Object.entries(split(next))) {
    if (value === before[part]) continue;
    const text = JSON.stringify(value);
    if (text !== JSON.stringify(before[part])) changed[part] = text;
  }
  return changed;
}

/** `base` with a patch's parts in place of its own. */
export function withPatch(base: DesignFile, patch: Parts): DesignFile {
  const held = split(base);
  const own = each(patch, (text, part) => like(held[part], JSON.parse(text)));
  return join({ ...held, ...own }, base);
}

/** What each parts object read as, kept while something holds that object. */
const reads = new WeakMap<Parts, { readonly values: Values; readonly doc: DesignFile }>();

/** The design in `parts`, each part that `last` had the same taken from its reading. */
export function readParts(parts: Parts, last?: Parts): DesignFile {
  const known = reads.get(parts);
  if (known) return known.doc;
  const read = last && reads.get(last);
  const before = read?.values;
  const values = each(parts, (text, part) =>
    before && last?.[part] === text ? before[part] : like(before?.[part], JSON.parse(text)),
  );
  const doc = join(values, read?.doc);
  reads.set(parts, { values, doc });
  return doc;
}
