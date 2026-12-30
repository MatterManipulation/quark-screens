// A design in parts, as it travels: one JSON text for each screen, each component and each other
// top-level key, so a change sends only the parts it touched. Three parts say what goes where:
// `keys`, the file's own keys in order; `pages`, each page with its screens' IDs; `components`,
// the components' IDs in order. A part none of them names is not in the design, so taking a
// screen, a component or a key out sends no more than that.
import { like } from "./like.js";
import type { Drawn } from "./still.js";
import type { DesignFile, Page } from "./types.js";

/** JSON texts by part: `keys`, `pages`, `tokens`…, `screen:<id>` and `component:<id>`. */
export type Parts = Readonly<Record<string, string>>;
type Values = Readonly<Record<string, unknown>>;
type PageOrder = Omit<Page, "screens"> & { readonly screens: readonly string[] };

const screenPart = (id: string) => `screen:${id}`;
const componentPart = (id: string) => `component:${id}`;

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
      ...Object.fromEntries(
        Object.entries(doc.components).map(([id, component]) => [componentPart(id), component]),
      ),
    }),
  };
}

/** What `values` has under a name a patch gave, never what every object has. */
const ownOf = (values: Values, name: string) =>
  Object.hasOwn(values, name) ? values[name] : undefined;

/** The design `values` make. Its components are `held`'s very object when none changed: what
 * was drawn or counted for them is kept by that object. */
function join(values: Values, held?: DesignFile): DesignFile {
  const pages = (values.pages as readonly PageOrder[]).map((page) => ({
    ...page,
    screens: page.screens.map((id) => values[screenPart(id)]),
  }));
  const ids = values.components as readonly string[] | undefined;
  const components =
    ids &&
    like(held?.components, Object.fromEntries(ids.map((id) => [id, values[componentPart(id)]])));
  const whole: Values = { ...values, pages, components };
  const keys = values.keys as readonly string[];
  return Object.fromEntries(keys.map((key) => [key, ownOf(whole, key)])) as DesignFile;
}

const each = <A, B>(from: Readonly<Record<string, A>>, to: (value: A, part: string) => B) =>
  Object.fromEntries(Object.entries(from).map(([part, value]) => [part, to(value, part)]));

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
  const sent = each(patch, (text, part) => like(ownOf(held, part), JSON.parse(text)));
  return join({ ...held, ...sent }, base);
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
