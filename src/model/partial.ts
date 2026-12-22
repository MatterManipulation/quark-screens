// Partial Keep: a proposal as keepable parts (each screen, token, component, link, picture,
// page, linked library and file-wide setting it changes), what each part needs to stand on its own, and the
// file with only the chosen parts laid over it. The merge does the work (mergeDocs `only`).
import { allScreens, screenById } from "./edit.js";
import { splitLibraryId, tokenProvenance } from "./library-view.js";
import { linkKey, mergeDocs } from "./merge.js";
import { parsePartId } from "./merge-parts.js";
import { usedMotions } from "./motions.js";
import { planExpandedKeep } from "./partial-layers.js";
import { refsIn } from "./refs.js";
import type { DesignFile, Link, Screen } from "./types.js";

export type PartKind = "screen" | "token" | "component" | "link" | "picture" | "page" | "other";
export type PartChange = "added" | "changed" | "removed";

export type Part = {
  /** `screen:home`, `token:color.accent`, `component:dock`, `link:…`, `brief`… */
  readonly id: string;
  readonly kind: PartKind;
  readonly name: string;
  readonly change: PartChange;
  /** Other parts of the same proposal this one can't be kept without. */
  readonly needs: readonly string[];
};

/** The order a person reads a change in. */
export const partKinds: readonly PartKind[] = [
  "screen",
  "token",
  "component",
  "link",
  "picture",
  "page",
  "other",
];

const json = (value: unknown) => JSON.stringify(value);

/** Every layer ID in a screen, its states' added layers included. */
function layerIds(screen: Screen): Set<string> {
  const ids = new Set<string>();
  const walk = (item: unknown) => {
    if (Array.isArray(item)) for (const inner of item) walk(inner);
    else if (typeof item === "object" && item !== null) {
      const record = item as Record<string, unknown>;
      if (typeof record.id === "string") ids.add(record.id);
      for (const inner of Object.values(record)) walk(inner);
    }
  };
  walk([screen.root, screen.states]);
  return ids;
}

/** Whether `base` already has the screen, state and layer a link, check or start names. */
function standsIn(
  base: DesignFile,
  at: { readonly screen: string; readonly state?: string; readonly layer?: string },
): boolean {
  const screen = screenById(base, at.screen);
  if (!screen) return false;
  if (at.state && at.state !== "default" && !screen.states?.some((s) => s.id === at.state))
    return false;
  return at.layer === undefined || layerIds(screen).has(at.layer);
}

function changeOf(before: unknown, after: unknown): PartChange {
  return before === undefined ? "added" : after === undefined ? "removed" : "changed";
}

/** Keys of two records whose values differ. */
function differing<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (key) => json(a[key]) !== json(b[key]),
  );
}

function linkName(link: Link, file: DesignFile): string {
  const from = screenById(file, link.from.screen)?.name ?? link.from.screen;
  const what = link.label ?? link.from.layer;
  const when =
    link.on === "after"
      ? `after ${Math.round((link.after ?? 0) / 100) / 10} s`
      : link.on === "event"
        ? `on ${link.event ?? "an event"}`
        : what;
  const to =
    link.to === null
      ? "the end"
      : link.to === "back"
        ? "back"
        : (screenById(file, link.to.screen)?.name ?? link.to.screen);
  return `${from}${when ? `: ${when}` : ""} → ${to}`;
}

type Draft = { id: string; kind: PartKind; name: string; change: PartChange; needs: string[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The widths (`at` keys) and modes (a screen's `mode`, per-mode values and refs) a value names. */
function widthsAndModes(value: unknown): { widths: Set<string>; modes: Set<string> } {
  const widths = new Set<string>();
  const modes = new Set<string>();
  const walk = (item: unknown) => {
    if (Array.isArray(item)) for (const inner of item) walk(inner);
    if (!isRecord(item)) return;
    if (isRecord(item.at)) for (const key of Object.keys(item.at)) widths.add(key);
    if (typeof item.mode === "string") modes.add(item.mode);
    for (const keyed of [item.modes, item.src])
      if (isRecord(keyed)) for (const key of Object.keys(keyed)) modes.add(key);
    if (isRecord(item.refs))
      for (const key of Object.keys(item.refs)) {
        const mode = key.split("/")[1];
        if (mode !== undefined) modes.add(mode);
      }
    for (const inner of Object.values(item)) walk(inner);
  };
  walk(value);
  return { widths, modes };
}

/** Each part the proposal changes from its base, in reading order, with what it needs. */
export function proposalParts(base: DesignFile, proposed: DesignFile): readonly Part[] {
  const drafts: Draft[] = [];
  const add = (draft: Omit<Draft, "needs">, needs: string[] = []) =>
    drafts.push({ ...draft, needs });
  // A width or mode the proposal adds comes with whatever uses it.
  const baseWidths = new Set(Object.keys(base.breakpoints ?? {}));
  const baseModes = new Set(base.tokens.modes);
  const widthsAndModesOf = (value: unknown) => {
    const named = widthsAndModes(value);
    return [
      ...([...named.widths].some((width) => !baseWidths.has(width)) ? ["breakpoints"] : []),
      ...([...named.modes].some((mode) => !baseModes.has(mode)) ? ["modes"] : []),
    ];
  };
  const usesOf = (value: unknown) => {
    const refs = refsIn(value, proposed);
    // A linked token, component or motion comes with its library's part.
    const kits = [
      ...[...refs.components].map((id) => splitLibraryId(id)?.kit),
      ...[...refs.motions].map((id) => splitLibraryId(id)?.kit),
      ...[...refs.tokens].map((name) => {
        const from = tokenProvenance(proposed, name);
        return from?.kind === "library" ? from.kit : undefined;
      }),
    ].filter((kit) => kit !== undefined);
    return [
      ...[...refs.tokens].map((name) => `token:${name}`),
      ...[...refs.components].map((id) => `component:${id}`),
      ...[...refs.motions].map((id) => `motion:${id}`),
      ...[...refs.pictures].map((id) => `picture:${id}`),
      ...kits.map((kit) => `library:${kit}`),
      ...widthsAndModesOf(value),
    ];
  };

  // Screens, with their page: a move to another page is a change.
  const placed = (doc: DesignFile) =>
    new Map(
      doc.pages.flatMap((page) =>
        page.screens.map((screen) => [screen.id, json([page.id, screen])] as const),
      ),
    );
  const before = placed(base);
  const after = placed(proposed);
  const baseLinks = base.links ?? [];
  for (const screen of allScreens(proposed)) {
    if (before.get(screen.id) === after.get(screen.id)) continue;
    const page = proposed.pages.find((item) => item.screens.some((s) => s.id === screen.id));
    add(
      {
        id: `screen:${screen.id}`,
        kind: "screen",
        name: screen.name,
        change: changeOf(before.get(screen.id), screen),
      },
      [
        ...usesOf(screen),
        ...(page ? [`page:${page.id}`] : []),
        // A screen drawn beneath this one (or one of its states) must be there too.
        ...[screen.under, ...(screen.states ?? []).map((state) => state.under)]
          .filter((under) => under !== undefined && !standsIn(base, under))
          .map((under) => `screen:${under?.screen}`),
      ],
    );
  }
  for (const screen of allScreens(base)) {
    if (after.has(screen.id)) continue;
    // Taking a screen away takes the links, checks and start that point at it.
    const pointing = [
      ...baseLinks
        .filter(
          (link) =>
            link.from.screen === screen.id ||
            (typeof link.to === "object" && link.to?.screen === screen.id),
        )
        .map((link) => `link:${linkKey(link)}`),
      ...(base.checks ?? [])
        .filter((check) => check.scope.screen === screen.id)
        .map((check) => `check:${check.id}`),
      ...(base.start?.screen === screen.id ? ["start"] : []),
    ];
    add(
      { id: `screen:${screen.id}`, kind: "screen", name: screen.name, change: "removed" },
      pointing,
    );
  }

  const tokensBefore = base.tokens.set;
  const tokensAfter = proposed.tokens.set;
  for (const name of differing(tokensBefore, tokensAfter).sort())
    add(
      {
        id: `token:${name}`,
        kind: "token",
        name,
        change: changeOf(tokensBefore[name], tokensAfter[name]),
      },
      usesOf(tokensAfter[name]),
    );

  const componentsBefore = base.components ?? {};
  const componentsAfter = proposed.components ?? {};
  for (const id of differing(componentsBefore, componentsAfter)) {
    const component = componentsAfter[id] ?? componentsBefore[id];
    add(
      {
        id: `component:${id}`,
        kind: "component",
        name: component?.name ?? id,
        change: changeOf(componentsBefore[id], componentsAfter[id]),
      },
      usesOf(componentsAfter[id]),
    );
  }

  const motionsBefore = base.motions ?? {};
  const motionsAfter = proposed.motions ?? {};
  for (const id of differing(motionsBefore, motionsAfter)) {
    const motion = motionsAfter[id] ?? motionsBefore[id];
    const change = changeOf(motionsBefore[id], motionsAfter[id]);
    const needs =
      change === "removed"
        ? [
            // Deleting a motion requires keeping the screen/component changes that dropped or retargeted its canvas layers.
            ...allScreens(base)
              .filter((screen) => usedMotions([screen.root, screen.states]).has(id))
              .map((screen) => `screen:${screen.id}`),
            ...Object.entries(base.components ?? {})
              .filter(([, comp]) => usedMotions([comp.root, comp.props]).has(id))
              .map(([compId]) => `component:${compId}`),
          ]
        : (motionsAfter[id]?.tokens ?? []).map((name) => `token:${name}`);
    add(
      {
        id: `motion:${id}`,
        kind: "other",
        name: `Motion: ${motion?.name ?? id}`,
        change,
      },
      needs,
    );
  }

  const linksBefore = new Map(baseLinks.map((link) => [linkKey(link), link]));
  const linksAfter = new Map((proposed.links ?? []).map((link) => [linkKey(link), link]));
  for (const key of differing(Object.fromEntries(linksBefore), Object.fromEntries(linksAfter))) {
    const link = linksAfter.get(key) ?? linksBefore.get(key);
    if (!link) continue;
    const ends = linksAfter.has(key)
      ? [link.from, ...(typeof link.to === "object" && link.to ? [link.to] : [])]
      : [];
    add(
      {
        id: `link:${key}`,
        kind: "link",
        name: linkName(link, linksAfter.has(key) ? proposed : base),
        change: changeOf(linksBefore.get(key), linksAfter.get(key)),
      },
      ends.filter((end) => !standsIn(base, end)).map((end) => `screen:${end.screen}`),
    );
  }

  const librariesBefore = base.libraries ?? {};
  const librariesAfter = proposed.libraries ?? {};
  for (const kit of differing(librariesBefore, librariesAfter)) {
    const library = librariesAfter[kit] ?? librariesBefore[kit];
    add({
      id: `library:${kit}`,
      kind: "other",
      name: `Library ${library?.title ?? kit}`,
      change: changeOf(librariesBefore[kit], librariesAfter[kit]),
    });
  }

  // Pictures a library carried come with its part.
  const assetsBefore = base.assets ?? {};
  for (const [id, asset] of Object.entries(proposed.assets ?? {}))
    if (!Object.hasOwn(assetsBefore, id) && asset.kit === undefined)
      add({ id: `picture:${id}`, kind: "picture", name: asset.name, change: "added" });

  for (const page of proposed.pages) {
    const was = base.pages.find((item) => item.id === page.id);
    if (!was || was.name !== page.name)
      add({
        id: `page:${page.id}`,
        kind: "page",
        name: page.name,
        change: was ? "changed" : "added",
      });
  }
  for (const page of base.pages)
    if (!proposed.pages.some((item) => item.id === page.id))
      add({ id: `page:${page.id}`, kind: "page", name: page.name, change: "removed" });

  const dataBefore = base.data ?? {};
  const dataAfter = proposed.data ?? {};
  for (const id of differing(dataBefore, dataAfter))
    add({
      id: `data:${id}`,
      kind: "other",
      name: `Sample data ${id}`,
      change: changeOf(dataBefore[id], dataAfter[id]),
    });
  const checksBefore = Object.fromEntries((base.checks ?? []).map((c) => [c.id, c]));
  const checksAfter = Object.fromEntries((proposed.checks ?? []).map((c) => [c.id, c]));
  for (const id of differing(checksBefore, checksAfter)) {
    const check = checksAfter[id] ?? checksBefore[id];
    const scope = checksAfter[id]?.scope;
    add(
      {
        id: `check:${id}`,
        kind: "other",
        name: `Check: ${check?.says ?? id}`,
        change: changeOf(checksBefore[id], checksAfter[id]),
      },
      scope && !standsIn(base, scope) ? [`screen:${scope.screen}`] : [],
    );
  }
  // A journey is its own part, so ticking one screen never brings the proposal's journeys.
  const journeysBefore = Object.fromEntries((base.journeys ?? []).map((j) => [j.id, j]));
  const journeysAfter = Object.fromEntries((proposed.journeys ?? []).map((j) => [j.id, j]));
  for (const id of differing(journeysBefore, journeysAfter)) {
    const journey = journeysAfter[id] ?? journeysBefore[id];
    const from = journeysAfter[id]?.from;
    add(
      {
        id: `journey:${id}`,
        kind: "other",
        name: `Journey: ${journey?.name ?? id}`,
        change: changeOf(journeysBefore[id], journeysAfter[id]),
      },
      from && !standsIn(base, from) ? [`screen:${from.screen}`] : [],
    );
  }
  const singles: readonly [string, string, unknown, unknown][] = [
    ["brief", "The brief", base.brief, proposed.brief],
    ["start", "Start screen", base.start, proposed.start],
    ["breakpoints", "Widths", base.breakpoints, proposed.breakpoints],
    ["modes", "Modes", base.tokens.modes, proposed.tokens.modes],
  ];
  for (const [id, name, was, now] of singles)
    if (json(was) !== json(now))
      add(
        { id, kind: "other", name, change: changeOf(was, now) },
        id === "start" && proposed.start && !standsIn(base, proposed.start)
          ? [`screen:${proposed.start.screen}`]
          : [],
      );

  // Only parts of this proposal count as needs, never the part itself.
  const ids = new Set(drafts.map((draft) => draft.id));
  const order = new Map(partKinds.map((kind, index) => [kind, index]));
  return drafts
    .map((draft) => ({
      ...draft,
      needs: [...new Set(draft.needs)].filter((need) => need !== draft.id && ids.has(need)),
    }))
    .sort((a, b) => (order.get(a.kind) ?? 0) - (order.get(b.kind) ?? 0));
}

/** The chosen parts with everything they need, followed through. */
export function withNeeds(parts: readonly Part[], chosen: Iterable<string>): Set<string> {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const out = new Set<string>();
  const queue = [...chosen].filter((id) => byId.has(id));
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (out.has(id)) continue;
    out.add(id);
    queue.push(...(byId.get(id)?.needs ?? []));
  }
  return out;
}

/** Parts that come along with the chosen ones without being chosen themselves. */
export function comesWith(parts: readonly Part[], chosen: ReadonlySet<string>): readonly Part[] {
  const all = withNeeds(parts, chosen);
  return parts.filter((part) => all.has(part.id) && !chosen.has(part.id));
}

/** `base` with only the named parts of `proposed` laid over it. */
export function takeParts(
  base: DesignFile,
  proposed: DesignFile,
  ids: ReadonlySet<string>,
): DesignFile {
  return mergeDocs(base, proposed, base, (part) => ids.has(part)).doc;
}

export type KeepPlan = {
  /** Parts kept now, needs included, less the ones the person kept their own version of. */
  readonly keep: ReadonlySet<string>;
  /** Parts that stay waiting as the proposal's rest. */
  readonly rest: ReadonlySet<string>;
  /** The rest's new base: the old base with what was kept or settled laid over it. */
  readonly restBase: DesignFile | undefined;
};

/**
 * What a Keep of `chosen` (all when undefined) does: `mine` are clashing parts the person
 * keeps their own version of; they are settled, so they leave the proposal too.
 * Accepts screen-level IDs (`screen:home`), layer IDs (`layer:home/title`), field IDs
 * (`layer:home/title.text`) and state IDs (`state:home/failed`).
 */
export function planKeep(
  base: DesignFile,
  proposed: DesignFile,
  chosen: readonly string[] | undefined,
  mine: readonly string[] = [],
): KeepPlan {
  const topParts = proposalParts(base, proposed);
  const expanded = new Set<string>();
  let expandBreakpoints = false;
  const maybeExpand = (id: string) => {
    const parsed = parsePartId(id);
    if (parsed.kind === "layer" || parsed.kind === "state") {
      if (screenById(base, parsed.screen) && screenById(proposed, parsed.screen))
        expanded.add(parsed.screen);
    } else if (parsed.kind === "screen" && parsed.field) {
      if (screenById(base, parsed.screen) && screenById(proposed, parsed.screen))
        expanded.add(parsed.screen);
    } else if (parsed.kind === "breakpoints" && parsed.key) {
      expandBreakpoints = true;
    }
  };
  for (const id of chosen ?? []) maybeExpand(id);
  for (const id of mine) maybeExpand(id);

  if (expanded.size > 0 || expandBreakpoints) {
    return planExpandedKeep(base, proposed, topParts, expanded, expandBreakpoints, chosen, mine, {
      refsIn,
      standsIn,
      withNeeds,
      takeParts,
    });
  }

  const settled = new Set(mine.filter((id) => topParts.some((part) => part.id === id)));
  const wanted = withNeeds(topParts, chosen ?? topParts.map((part) => part.id));
  const keep = new Set([...wanted].filter((id) => !settled.has(id)));
  const done = new Set([...keep, ...settled]);
  const rest = new Set(topParts.map((part) => part.id).filter((id) => !done.has(id)));
  return {
    keep,
    rest,
    restBase: rest.size > 0 ? takeParts(base, proposed, done) : undefined,
  };
}
