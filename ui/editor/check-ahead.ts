// The first edit of a design checks all of it, later ones only what they changed (passed.ts).
// So a design just opened is checked while the page has nothing to do, a piece at a time.
// Nothing is taken on trust: an edit still asks the same check, and what a piece's check found
// wrong, or hadn't come to yet, is checked then.
import { usedComponents } from "../../src/model/components.js";
import { effectiveComponents, libraryComponentId } from "../../src/model/library-view.js";
import type { Components, DesignFile } from "../../src/model/types.js";
import { checkFile } from "../../src/model/validate.js";

const componentsAtOnce = 8;

/** Every component's ID, each after those it draws. */
function inOrder(all: Components): readonly string[] {
  const met = new Set<string>();
  const order: string[] = [];
  const add = (id: string) => {
    if (met.has(id) || !Object.hasOwn(all, id)) return;
    met.add(id);
    for (const used of usedComponents(all[id])) add(used);
    order.push(id);
  };
  for (const id of Object.keys(all)) add(id);
  return order;
}

/** `doc` as smaller designs of the same parts: its components, a few more each time, then
 * each screen with all of them. */
export function* piecesOf(doc: DesignFile): Generator<DesignFile> {
  // What joins screens would only be reported as missing them.
  const { links: _links, start: _start, journeys: _journeys, checks: _checks, ...rest } = doc;
  const order = inOrder(effectiveComponents(doc) ?? {});
  for (let had = 0; had < order.length; had += componentsAtOnce) {
    const now = new Set(order.slice(0, had + componentsAtOnce));
    const some = (set: Components | undefined, name = (id: string) => id) =>
      set && Object.fromEntries(Object.entries(set).filter(([id]) => now.has(name(id))));
    const libraries = Object.entries(doc.libraries ?? {}).map(([kit, library]) => [
      kit,
      { ...library, components: some(library.components, (id) => libraryComponentId(kit, id)) },
    ]);
    yield {
      ...rest,
      pages: doc.pages.slice(0, 1).map((page) => ({ ...page, screens: [] })),
      ...(doc.components && { components: some(doc.components) }),
      ...(doc.libraries && { libraries: Object.fromEntries(libraries) }),
    };
  }
  for (const page of doc.pages)
    for (const screen of page.screens) yield { ...rest, pages: [{ ...page, screens: [screen] }] };
}

/** Checks `doc` in the page's idle time; answers how to stop. Where a browser can't tell when
 * it is idle, the first edit checks everything, as it would without this. */
export function checkAhead(doc: DesignFile): () => void {
  if (typeof requestIdleCallback === "undefined") return () => {};
  const pieces = piecesOf(doc);
  const go = (idle: IdleDeadline) => {
    do {
      const { value, done } = pieces.next();
      if (done) return;
      checkFile(value);
    } while (idle.timeRemaining() > 0);
    next = requestIdleCallback(go);
  };
  let next = requestIdleCallback(go);
  return () => cancelIdleCallback(next);
}
