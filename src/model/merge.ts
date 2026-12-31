// Three-way merge of design files: per layer and per field inside each screen (and per state),
// plus per screen-level field, token, component, link, data set, check, journey and breakpoint.
// Used to Keep a proposal (ours = the proposal, theirs = the accepted file) and to rebase the
// person's unsaved edits over a change from elsewhere.
import { allScreens } from "./edit.js";
import { settleAssets } from "./library-parts.js";
import { breakpointPartId, clashTitle, wantsPart } from "./merge-parts.js";
import { mergeScreen, screenAtomChanges } from "./merge-screens.js";
import { findNode, stateTree } from "./states.js";
import type { Components, DesignFile, Link, Node, NodeDelta, Page, Screen } from "./types.js";

export type Merged = {
  readonly doc: DesignFile;
  /** Plain-word names of what both sides changed differently; ours won each. */
  readonly clashes: readonly string[];
  /** The same clashes as part IDs, so a person can see and choose each one. */
  readonly clashParts: readonly string[];
};

/**
 * One keepable piece of a change, by kind: `screen:home`, `screen:home.name`,
 * `layer:home/title`, `layer:home/title.text`, `state:home/failed`, `state:home/failed.name`,
 * `token:color.accent`, `component:dock`, `link:…`, `data:plants`, `check:c1`, `journey:j1`,
 * `picture:abc`, `page:p2`, `library:matter`, `breakpoints.tablet`, and `brief`, `start`,
 * `breakpoints`, `modes`.
 */
export type PartFilter = (part: string) => boolean;

export const linkKey = (link: Link) => JSON.stringify([link.from, link.on, link.event, link.label]);

const json = (value: unknown) => JSON.stringify(value);

/** Keys whose value ours changed since base, and those that theirs changed differently too. */
function changedKeys<T>(
  base: ReadonlyMap<string, T>,
  ours: ReadonlyMap<string, T>,
  theirs: ReadonlyMap<string, T>,
  only?: (key: string) => boolean,
): { changed: string[]; clashing: string[] } {
  const keys = [...new Set([...base.keys(), ...ours.keys()])];
  const changed = keys.filter(
    (key) => json(base.get(key)) !== json(ours.get(key)) && (only?.(key) ?? true),
  );
  const clashing = changed.filter(
    (key) =>
      json(base.get(key)) !== json(theirs.get(key)) &&
      json(ours.get(key)) !== json(theirs.get(key)),
  );
  return { changed, clashing };
}

/** Theirs, with each key ours changed taken from ours (or dropped where ours removed it). */
function pick<T>(
  theirs: ReadonlyMap<string, T>,
  ours: ReadonlyMap<string, T>,
  changed: readonly string[],
): Map<string, T> {
  const merged = new Map(theirs);
  for (const key of changed) {
    const value = ours.get(key);
    if (value === undefined) merged.delete(key);
    else merged.set(key, value);
  }
  return merged;
}

type PlacedScreen = { readonly screen: Screen; readonly page: string };

function placedOf(doc: DesignFile): Map<string, PlacedScreen> {
  return new Map(
    doc.pages.flatMap((page) =>
      page.screens.map((screen) => [screen.id, { screen, page: page.id }] as const),
    ),
  );
}

/** Breakpoint keys referenced by any `at` override inside `value`. */
function usedAtBreakpoints(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) usedAtBreakpoints(item, into);
  } else if (typeof value === "object" && value !== null) {
    const rec = value as Record<string, unknown>;
    if (typeof rec.at === "object" && rec.at !== null && !Array.isArray(rec.at)) {
      for (const key of Object.keys(rec.at as Record<string, unknown>)) into.add(key);
    }
    for (const v of Object.values(rec)) usedAtBreakpoints(v, into);
  }
  return into;
}

/** Strip `at[bp]` entries for dropped breakpoints so the merged file always validates. */
function stripAtBreakpoints(node: Node, drop: ReadonlySet<string>): Node {
  let next: Node = node;
  if (node.at && Object.keys(node.at).some((k) => drop.has(k))) {
    const kept = Object.fromEntries(Object.entries(node.at).filter(([k]) => !drop.has(k)));
    const { at: _at, ...rest } = next;
    next = (Object.keys(kept).length > 0 ? { ...rest, at: kept } : rest) as Node;
  }
  if (next.children) {
    const kids = next.children.map((child) => stripAtBreakpoints(child, drop));
    if (kids.some((c, i) => c !== next.children?.[i])) next = { ...next, children: kids };
  }
  return next;
}

function stripDeltaBreakpoints(delta: NodeDelta, drop: ReadonlySet<string>): NodeDelta {
  if (delta.replace) return { replace: stripAtBreakpoints(delta.replace, drop) };
  let set = delta.set;
  if (set?.at && typeof set.at === "object" && !Array.isArray(set.at)) {
    const raw = set.at as Record<string, unknown>;
    if (Object.keys(raw).some((k) => drop.has(k))) {
      const kept = Object.fromEntries(Object.entries(raw).filter(([k]) => !drop.has(k)));
      set = { ...set, at: Object.keys(kept).length > 0 ? (kept as never) : null };
    }
  }
  const add = delta.add?.map((child) => stripAtBreakpoints(child, drop));
  const edit = delta.edit?.map((item) => ({
    ...item,
    delta: stripDeltaBreakpoints(item.delta, drop),
  }));
  return {
    ...(set && { set }),
    ...(delta.remove && { remove: delta.remove }),
    ...(add && { add }),
    ...(delta.order && { order: delta.order }),
    ...(edit && { edit }),
  };
}

function stripDocBreakpoints(
  pages: readonly Page[],
  components: Components,
  drop: ReadonlySet<string>,
): { readonly pages: readonly Page[]; readonly components: Components } {
  if (drop.size === 0) return { pages, components };
  const cleanPages = pages.map((page) => ({
    ...page,
    screens: page.screens.map((screen) => ({
      ...screen,
      root: stripAtBreakpoints(screen.root, drop),
      ...(screen.states && {
        states: screen.states.map((s) => ({ ...s, delta: stripDeltaBreakpoints(s.delta, drop) })),
      }),
    })),
  }));
  const cleanComponents = Object.fromEntries(
    Object.entries(components).map(([id, comp]) => [
      id,
      {
        ...comp,
        root: stripAtBreakpoints(comp.root, drop),
        ...(comp.props && {
          props: Object.fromEntries(
            Object.entries(comp.props).map(([k, p]) => [
              k,
              p.kind === "variant" && p.deltas
                ? {
                    ...p,
                    deltas: Object.fromEntries(
                      Object.entries(p.deltas).map(([opt, d]) => [
                        opt,
                        stripDeltaBreakpoints(d, drop),
                      ]),
                    ),
                  }
                : p,
            ]),
          ),
        }),
      },
    ]),
  );
  return { pages: cleanPages, components: cleanComponents };
}

function mergePages(
  base: DesignFile,
  ours: DesignFile,
  theirs: DesignFile,
  only?: PartFilter,
): { readonly pages: readonly Page[]; readonly clashParts: readonly string[] } {
  const bPlaced = placedOf(base);
  const oPlaced = placedOf(ours);
  const tPlaced = placedOf(theirs);
  const allIds = [...new Set([...bPlaced.keys(), ...oPlaced.keys(), ...tPlaced.keys()])];

  const resolved = new Map<string, PlacedScreen>();
  const movedOrAdded = new Set<string>();
  const clashParts: string[] = [];

  for (const id of allIds) {
    const b = bPlaced.get(id);
    const o = oPlaced.get(id);
    const t = tPlaced.get(id);
    const screenPart = `screen:${id}`;

    if (b && o && t) {
      const merged = mergeScreen(
        b.screen,
        o.screen,
        t.screen,
        { base: b.page, ours: o.page, theirs: t.page },
        only,
      );
      resolved.set(id, { screen: merged.screen, page: merged.page });
      if (merged.page !== t.page) movedOrAdded.add(id);
      for (const c of merged.clashParts) clashParts.push(c);
    } else if (b && !o && t) {
      if (wantsPart(only, screenPart)) {
        if (json([b.page, b.screen]) !== json([t.page, t.screen])) clashParts.push(screenPart);
      } else {
        resolved.set(id, t);
      }
    } else if (b && o && !t) {
      const changed = json([b.page, b.screen]) !== json([o.page, o.screen]);
      const wanted =
        changed &&
        (!only ||
          wantsPart(only, screenPart) ||
          screenAtomChanges(b.screen, o.screen, { base: b.page, proposed: o.page }).some((atom) =>
            wantsPart(only, atom.id),
          ));
      if (wanted) {
        clashParts.push(screenPart);
        resolved.set(id, o);
        movedOrAdded.add(id);
      }
    } else if (!b && o && !t) {
      if (wantsPart(only, screenPart)) {
        resolved.set(id, o);
        movedOrAdded.add(id);
      }
    } else if (!b && !o && t) {
      resolved.set(id, t);
    } else if (!b && o && t) {
      if (json([o.page, o.screen]) === json([t.page, t.screen])) {
        resolved.set(id, o);
      } else if (wantsPart(only, screenPart)) {
        clashParts.push(screenPart);
        resolved.set(id, o);
        if (o.page !== t.page) movedOrAdded.add(id);
      } else {
        resolved.set(id, t);
      }
    }
  }

  const hasResolvedScreen = (id: string) =>
    [...resolved.values()].some((entry) => entry.page === id);
  const pageWanted = (id: string) =>
    (!base.pages.some((p) => p.id === id) && (only?.(`page:${id}`) ?? true)) ||
    hasResolvedScreen(id);
  const pageRemovedByOurs = (id: string) =>
    base.pages.some((p) => p.id === id) &&
    !ours.pages.some((p) => p.id === id) &&
    (only?.(`page:${id}`) ?? true) &&
    !hasResolvedScreen(id);

  const pages = [
    ...theirs.pages.filter((page) => !pageRemovedByOurs(page.id)),
    ...ours.pages
      .filter((page) => !theirs.pages.some((own) => own.id === page.id) && pageWanted(page.id))
      .map((page) => ({ ...page, screens: [] as readonly Screen[] })),
  ].map((page) => {
    const ourPage = ours.pages.find((item) => item.id === page.id);
    const basePage = base.pages.find((item) => item.id === page.id);
    const renamed =
      ourPage && json(basePage?.name) !== json(ourPage.name) && (only?.(`page:${page.id}`) ?? true);
    if (
      renamed &&
      ourPage &&
      json(basePage?.name) !== json(page.name) &&
      ourPage.name !== page.name
    )
      clashParts.push(`page:${page.id}`);

    const inPlace = page.screens.flatMap((screen) => {
      const next = resolved.get(screen.id);
      return next && next.page === page.id && !movedOrAdded.has(screen.id) ? [next.screen] : [];
    });
    const placed = new Set(inPlace.map((screen) => screen.id));
    const order = ourPage?.screens.map((screen) => screen.id) ?? [];
    const screens = [...resolved.entries()]
      .filter(([id, entry]) => entry.page === page.id && !placed.has(id))
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .reduce<readonly Screen[]>((list, [id, entry]) => {
        const idx = order.indexOf(id);
        const before = idx >= 0 ? order.slice(0, idx).reverse() : [];
        const after = before
          .map((prior) => list.findIndex((item) => item.id === prior))
          .find((at) => at >= 0);
        const at = after === undefined ? 0 : after + 1;
        return [...list.slice(0, at), entry.screen, ...list.slice(at)];
      }, inPlace);

    return { ...page, name: renamed && ourPage ? ourPage.name : page.name, screens };
  });

  return { pages, clashParts };
}

/** Merge breakpoints per key and detect breakpoint delete-vs-override clashes. */
function mergeBreakpoints(
  base: Readonly<Record<string, number>> | undefined,
  ours: Readonly<Record<string, number>> | undefined,
  theirs: Readonly<Record<string, number>> | undefined,
  usedAfterMerge: ReadonlySet<string>,
  only?: PartFilter,
): {
  readonly value: Readonly<Record<string, number>> | undefined;
  readonly clashParts: readonly string[];
  readonly dropAt: ReadonlySet<string>;
} {
  const b = base ?? {};
  const o = ours ?? {};
  const t = theirs ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])];
  const out: Record<string, number> = {};
  const clashParts: string[] = [];
  const dropAt = new Set<string>();

  for (const key of keys) {
    const part = breakpointPartId(key);
    const wanted = wantsPart(only, part);
    const bv = b[key];
    const ov = o[key];
    const tv = t[key];
    const oursChanged = bv !== ov;
    const theirsChanged = bv !== tv;

    if (oursChanged && wanted) {
      if (theirsChanged && ov !== tv) clashParts.push(part);
      // Ours deleted a breakpoint that still has an `at` override after merge → clash!
      if (ov === undefined && usedAfterMerge.has(key)) {
        if (!clashParts.includes(part)) clashParts.push(part);
        dropAt.add(key);
      }
      if (ov !== undefined) out[key] = ov;
    } else if (tv === undefined && ov !== undefined && usedAfterMerge.has(key)) {
      // Theirs deleted a breakpoint while ours added/kept an `at` override for it.
      if (wanted) {
        clashParts.push(part);
        out[key] = ov;
      } else {
        dropAt.add(key);
      }
    } else if (tv !== undefined) {
      out[key] = tv;
    }
  }
  return { value: Object.keys(out).length > 0 ? out : undefined, clashParts, dropAt };
}

/** `doc` with each part that reads as `theirs` has it as that very object: what passed its
 * checks against it needn't be checked again (passed.ts). Merged screens are theirs already. */
function keepTheirs(doc: DesignFile, theirs: DesignFile): DesignFile {
  const held: Readonly<Record<string, unknown>> = theirs;
  return Object.fromEntries(
    Object.entries(doc).map(([key, value]) => [
      key,
      key !== "pages" && json(value) === json(held[key]) ? held[key] : value,
    ]),
  ) as DesignFile;
}

/**
 * `only`, when given, takes from ours just the parts it names (part IDs); the rest stays
 * as theirs has it. Partial Keep and a proposal's rest on its new base both use it.
 */
export function mergeDocs(
  base: DesignFile,
  ours: DesignFile,
  theirs: DesignFile,
  only?: PartFilter,
): Merged {
  const kind = (prefix: string) => (only ? (key: string) => only(`${prefix}:${key}`) : undefined);
  const one = (part: string) => only?.(part) ?? true;

  const { pages: rawPages, clashParts: screenClashes } = mergePages(base, ours, theirs, only);

  const tokensOf = (doc: DesignFile) => new Map(Object.entries(doc.tokens.set));
  const tokens = changedKeys(tokensOf(base), tokensOf(ours), tokensOf(theirs), kind("token"));
  const linksOf = (doc: DesignFile) => new Map((doc.links ?? []).map((l) => [linkKey(l), l]));
  const links = changedKeys(linksOf(base), linksOf(ours), linksOf(theirs), kind("link"));
  const componentsOf = (doc: DesignFile) => new Map(Object.entries(doc.components ?? {}));
  const components = changedKeys(
    componentsOf(base),
    componentsOf(ours),
    componentsOf(theirs),
    kind("component"),
  );
  const rawComponents = Object.fromEntries(
    Object.keys({ ...theirs.components, ...ours.components }).flatMap((id) => {
      const chosen = components.changed.includes(id)
        ? ours.components?.[id]
        : theirs.components?.[id];
      return chosen === undefined ? [] : [[id, chosen] as const];
    }),
  );

  const usedBps = usedAtBreakpoints([rawPages, rawComponents]);
  const breakpoints = mergeBreakpoints(
    base.breakpoints,
    ours.breakpoints,
    theirs.breakpoints,
    usedBps,
    only,
  );
  const { pages, components: mergedComponents } = stripDocBreakpoints(
    rawPages,
    rawComponents,
    breakpoints.dropAt,
  );

  const set = Object.fromEntries(
    Object.entries({ ...theirs.tokens.set, ...ours.tokens.set }).flatMap(([name]) => {
      const fromOurs = tokens.changed.includes(name);
      const chosen = fromOurs ? ours.tokens.set[name] : theirs.tokens.set[name];
      return chosen === undefined ? [] : [[name, chosen] as const];
    }),
  );
  const ourLinks = linksOf(ours);
  const theirLinks = (theirs.links ?? []).filter((link) => !links.changed.includes(linkKey(link)));
  const mergedLinks = [
    ...theirLinks,
    ...links.changed.flatMap((key) => {
      const link = ourLinks.get(key);
      return link ? [link] : [];
    }),
  ];
  // Detect links whose source layer/screen or target screen was removed on the other side.
  const mergedScreenMap = new Map(
    pages.flatMap((page) => page.screens.map((screen) => [screen.id, screen] as const)),
  );
  const brokenLinkKeys: string[] = [];
  for (const link of mergedLinks) {
    const fromScreen = mergedScreenMap.get(link.from.screen);
    const fromLayer = link.from.layer?.split("/")[0];
    const fromValid =
      fromScreen !== undefined &&
      (link.from.state === undefined ||
        (fromScreen.states ?? []).some((s) => s.id === link.from.state)) &&
      (fromLayer === undefined ||
        findNode(stateTree(fromScreen, link.from.state), fromLayer) !== undefined);
    const toTarget = link.to && link.to !== "back" ? link.to : undefined;
    const toScreen = toTarget ? mergedScreenMap.get(toTarget.screen) : undefined;
    const toValid =
      toTarget === undefined ||
      (toScreen !== undefined &&
        (toTarget.state === undefined ||
          (toScreen.states ?? []).some((s) => s.id === toTarget.state)));
    if (!fromValid || !toValid) brokenLinkKeys.push(linkKey(link));
  }
  const allLinkClashes = [...new Set([...links.clashing, ...brokenLinkKeys])];
  const startChanged = json(base.start) !== json(ours.start) && one("start");
  const start = startChanged ? ours.start : theirs.start;
  const startClash =
    startChanged &&
    json(base.start) !== json(theirs.start) &&
    json(ours.start) !== json(theirs.start);
  const briefChanged = json(base.brief) !== json(ours.brief) && one("brief");
  const brief = briefChanged ? ours.brief : theirs.brief;
  const briefClash =
    briefChanged &&
    json(base.brief) !== json(theirs.brief) &&
    json(ours.brief) !== json(theirs.brief);
  // A linked library is one part: its pinned Version moves whole, with the pictures it carried.
  const librariesOf = (doc: DesignFile) => new Map(Object.entries(doc.libraries ?? {}));
  const libraries = changedKeys(
    librariesOf(base),
    librariesOf(ours),
    librariesOf(theirs),
    kind("library"),
  );
  const mergedLibraries = pick(librariesOf(theirs), librariesOf(ours), libraries.changed);
  const dataOf = (doc: DesignFile) => new Map(Object.entries(doc.data ?? {}));
  const data = changedKeys(dataOf(base), dataOf(ours), dataOf(theirs), kind("data"));
  const mergedData = pick(dataOf(theirs), dataOf(ours), data.changed);
  const checksOf = (doc: DesignFile) => new Map((doc.checks ?? []).map((c) => [c.id, c]));
  const checks = changedKeys(checksOf(base), checksOf(ours), checksOf(theirs), kind("check"));
  const mergedChecks = [...pick(checksOf(theirs), checksOf(ours), checks.changed).values()];
  const journeysOf = (doc: DesignFile) => new Map((doc.journeys ?? []).map((j) => [j.id, j]));
  const journeys = changedKeys(
    journeysOf(base),
    journeysOf(ours),
    journeysOf(theirs),
    kind("journey"),
  );
  const mergedJourneys = [...pick(journeysOf(theirs), journeysOf(ours), journeys.changed).values()];
  const motionsOf = (doc: DesignFile) => new Map(Object.entries(doc.motions ?? {}));
  const motions = changedKeys(motionsOf(base), motionsOf(ours), motionsOf(theirs), kind("motion"));
  const mergedMotions = pick(motionsOf(theirs), motionsOf(ours), motions.changed);
  const {
    start: _start,
    links: _links,
    components: _components,
    motions: _motions,
    breakpoints: _breakpoints,
    data: _data,
    checks: _checks,
    journeys: _journeys,
    brief: _brief,
    libraries: _libraries,
    ...rest
  } = theirs;

  const screensOf = (doc: DesignFile) => new Map(allScreens(doc).map((s) => [s.id, s] as const));
  const labelFor = (part: string) => {
    const id = part.startsWith("screen:") ? part.slice(7).split(".")[0] : undefined;
    const fallback = id
      ? (screensOf(theirs).get(id)?.name ?? screensOf(ours).get(id)?.name ?? id)
      : undefined;
    return clashTitle(part, theirs, ours, fallback);
  };

  const mergedAssets = {
    ...theirs.assets,
    ...Object.fromEntries(
      Object.entries(ours.assets ?? {}).filter(([id, asset]) => {
        const held = theirs.assets?.[id];
        // A library's copy of a picture never renames the file's own (same bytes, same ID).
        if (held && held.kit === undefined && asset.kit !== undefined) return false;
        return (
          held !== undefined ||
          one(`picture:${id}`) ||
          // Any library taken from ours that carries it, whichever one it is tagged with.
          libraries.changed.some((kit) => ours.libraries?.[kit]?.assets?.includes(id))
        );
      }),
    ),
  };

  const doc: DesignFile = {
    ...rest,
    pages,
    tokens: {
      modes:
        json(base.tokens.modes) !== json(ours.tokens.modes) && one("modes")
          ? ours.tokens.modes
          : theirs.tokens.modes,
      set,
    },
    ...(mergedLinks.length > 0 && { links: mergedLinks }),
    ...(start && { start }),
    ...(breakpoints.value && { breakpoints: breakpoints.value }),
    ...(Object.keys(mergedAssets).length > 0 && { assets: mergedAssets }),
    ...(Object.keys(mergedComponents).length > 0 && { components: mergedComponents }),
    ...(mergedMotions.size > 0 && { motions: Object.fromEntries(mergedMotions) }),
    ...(mergedData.size > 0 && { data: Object.fromEntries(mergedData) }),
    ...(mergedChecks.length > 0 && { checks: mergedChecks }),
    ...(mergedJourneys.length > 0 && { journeys: mergedJourneys }),
    ...(brief && { brief }),
    ...(mergedLibraries.size > 0 && { libraries: Object.fromEntries(mergedLibraries) }),
  };
  return {
    doc: keepTheirs(settleAssets(doc), theirs),
    clashes: [
      ...screenClashes.map(labelFor),
      ...tokens.clashing,
      ...components.clashing.map(
        (id) => ours.components?.[id]?.name ?? theirs.components?.[id]?.name ?? id,
      ),
      ...motions.clashing.map((id) => ours.motions?.[id]?.name ?? theirs.motions?.[id]?.name ?? id),
      ...(allLinkClashes.length > 0 ? ["links"] : []),
      ...data.clashing.map((id) => `data ${id}`),
      ...checks.clashing.map((id) => `check ${id}`),
      ...journeys.clashing.map(
        (id) => `journey ${ours.journeys?.find((j) => j.id === id)?.name ?? id}`,
      ),
      ...breakpoints.clashParts.map(labelFor),
      ...(startClash ? ["start screen"] : []),
      ...(briefClash ? ["the brief"] : []),
      ...libraries.clashing.map(
        (kit) => `library ${ours.libraries?.[kit]?.title ?? theirs.libraries?.[kit]?.title ?? kit}`,
      ),
    ],
    clashParts: [
      ...screenClashes,
      ...tokens.clashing.map((name) => `token:${name}`),
      ...components.clashing.map((id) => `component:${id}`),
      ...motions.clashing.map((id) => `motion:${id}`),
      ...allLinkClashes.map((key) => `link:${key}`),
      ...data.clashing.map((id) => `data:${id}`),
      ...checks.clashing.map((id) => `check:${id}`),
      ...journeys.clashing.map((id) => `journey:${id}`),
      ...breakpoints.clashParts,
      ...(startClash ? ["start"] : []),
      ...(briefClash ? ["brief"] : []),
      ...libraries.clashing.map((kit) => `library:${kit}`),
    ],
  };
}
