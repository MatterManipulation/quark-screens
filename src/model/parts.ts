// A design in parts, as it travels: one JSON text for each screen and one for each other
// top-level key, so a change sends only the parts it touched. Two parts say what goes where:
// `keys`, the file's own keys in order, and `pages`, each page with its screens' IDs. A part
// neither names is not in the design, so taking a screen or a key out sends no more than that.
import type { DesignFile, Page } from "./types.js";

/** JSON texts by part: `keys`, `pages`, `tokens`…, and `screen:<id>`. */
export type Parts = Readonly<Record<string, string>>;
type Values = Readonly<Record<string, unknown>>;
type PageOrder = Omit<Page, "screens"> & { readonly screens: readonly string[] };

const screenPart = (id: string) => `screen:${id}`;

function split(doc: DesignFile): Values {
  const own = Object.entries(doc).filter(([, value]) => value !== undefined);
  return {
    ...Object.fromEntries(own),
    keys: own.map(([key]) => key),
    pages: doc.pages.map((page) => ({ ...page, screens: page.screens.map(({ id }) => id) })),
    ...Object.fromEntries(
      doc.pages.flatMap((page) => page.screens.map((screen) => [screenPart(screen.id), screen])),
    ),
  };
}

function join(values: Values): DesignFile {
  const pages = (values.pages as readonly PageOrder[]).map((page) => ({
    ...page,
    screens: page.screens.map((id) => values[screenPart(id)]),
  }));
  const keys = values.keys as readonly string[];
  return Object.fromEntries(
    keys.map((key) => [key, key === "pages" ? pages : values[key]]),
  ) as DesignFile;
}

const each = <A, B>(from: Readonly<Record<string, A>>, to: (value: A, part: string) => B) =>
  Object.fromEntries(Object.entries(from).map(([part, value]) => [part, to(value, part)]));

export const partsOf = (doc: DesignFile): Parts =>
  each(split(doc), (value) => JSON.stringify(value));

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

const isFields = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `now`, with everything in it that reads the same in `held` as that very object. One part
 * holds every component, and those an edit left alone needn't be checked or drawn again.
 */
export function like(held: unknown, now: unknown): unknown {
  if (held === undefined) return now;
  if (!isFields(held) || !isFields(now))
    return JSON.stringify(held) === JSON.stringify(now) ? held : now;
  const next = Object.fromEntries(
    Object.entries(now).map(([key, value]) => [
      key,
      Object.hasOwn(held, key) ? like(held[key], value) : value,
    ]),
  );
  const [keys, before] = [Object.keys(next), Object.keys(held)];
  const same =
    keys.length === before.length &&
    keys.every((key, index) => key === before[index] && next[key] === held[key]);
  return same ? held : next;
}

/** `base` with a patch's parts in place of its own. */
export function withPatch(base: DesignFile, patch: Parts): DesignFile {
  const held = split(base);
  return join({ ...held, ...each(patch, (text, part) => like(held[part], JSON.parse(text))) });
}

/** What each parts object read as, kept while something holds that object. */
const reads = new WeakMap<Parts, { readonly values: Values; readonly doc: DesignFile }>();

/** The design in `parts`, each part that `last` had the same taken from its reading. */
export function readParts(parts: Parts, last?: Parts): DesignFile {
  const known = reads.get(parts);
  if (known) return known.doc;
  const before = last && reads.get(last)?.values;
  const values = each(parts, (text, part) =>
    before && last[part] === text ? before[part] : like(before?.[part], JSON.parse(text)),
  );
  const doc = join(values);
  reads.set(parts, { values, doc });
  return doc;
}
