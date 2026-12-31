// What agents read. Names and counts first, then one item; no echo, no empty fields.

import { isDeepStrictEqual } from "node:util";
import fonts from "../assets/fonts/fonts.json" with { type: "json" };
import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import { componentsKit, componentsOutline } from "./answers-components.js";
import { drawnTree, ownerOf } from "./model/components.js";
import { picksFor } from "./model/data.js";
import { allScreens, screenById } from "./model/edit.js";
import { type FieldSpec, fields, fieldsFor, nodeTypes } from "./model/fields.js";
import { iconCount, matterIconNames, searchIconGroups, searchIcons } from "./model/icons.js";
import {
  effectiveComponents,
  effectiveMotions,
  effectiveTokens,
  ownParts,
  tokenProvenance,
} from "./model/library-view.js";
import { motionCodeBytes } from "./model/motions.js";
import { linksAt } from "./model/routes.js";
import { starterNames, starters } from "./model/starters.js";
import { countNodes, findNode, stateTree } from "./model/states.js";
import { tokenUses, tokenValue } from "./model/tokens.js";
import type {
  DesignFile,
  Destination,
  Link,
  Motion,
  MotionParam,
  Node,
  Screen,
} from "./model/types.js";
import { limits } from "./model/types.js";
import { underOf } from "./model/under.js";
import { placedComponents } from "./model/uses.js";
import { atWidth, shownAt } from "./model/widths.js";

export const pageSize = 60;

export { answerBudget };

type OutlineRow = { readonly page: string; readonly screen: OutlineScreen };

type OutlineScreen = {
  readonly id: string;
  readonly name: string;
  /** Left out when every screen has the same, said once at the head. */
  readonly size?: string;
  /** Every layer in its stored tree, hidden ones too (a read trims those). */
  readonly layers: number;
  readonly states?: readonly string[];
  readonly links?: number;
  readonly mode?: string;
  readonly ends?: true;
  readonly ref?: true;
  readonly widths?: readonly number[];
  readonly data?: Readonly<Record<string, string>>;
};

/**
 * Each linked library in short: where from, the Version pinned and the newest saved one, and
 * how many components, tokens and motions it brings.
 */
function librariesOutline(
  file: DesignFile,
  latest: ReadonlyMap<string, number>,
  updates: Readonly<Record<string, object>>,
) {
  const entries = Object.entries(file.libraries ?? {});
  if (!entries.length) return undefined;
  return Object.fromEntries(
    entries.map(([kit, library]) => [
      kit,
      {
        file: library.file,
        title: library.title,
        rev: library.rev,
        ...(latest.has(library.file) && { latestRev: latest.get(library.file) }),
        ...(updates[kit] && { update: updates[kit] }),
        components: Object.keys(library.components ?? {}).length,
        tokens: Object.keys(library.tokens ?? {}).length,
        ...(library.motions && { motions: Object.keys(library.motions).length }),
      },
    ]),
  );
}

function motionParamSig(name: string, param: MotionParam): string {
  if (param.kind === "choice") return `${name} ${param.options.join("|")}`;
  if (param.kind === "number") return `${name} ${param.min}..${param.max}`;
  return `${name} toggle`;
}

function motionsOutline(motions: Readonly<Record<string, Motion>> | undefined) {
  const entries = Object.entries(motions ?? {});
  if (!entries.length) return {};
  return {
    motions: Object.fromEntries(
      entries.map(([id, m]) => {
        const params = Object.entries(m.params ?? {}).map(([k, p]) => motionParamSig(k, p));
        return [id, params.length ? `${m.name}: ${params.join(", ")}` : m.name];
      }),
    ),
  };
}

const motionSourceNote = "Read again with source: true for the motion's code.";

export type MotionAnswer = {
  readonly rev: number;
  readonly motion: {
    readonly id: string;
    readonly name: string;
    readonly fps?: number;
    readonly stillAt?: number;
    readonly params?: Readonly<Record<string, MotionParam>>;
    readonly tokens?: readonly string[];
    readonly codeBytes: number;
    readonly code?: string;
  };
  /** Said when the source was left out. */
  readonly source?: string;
};

export function readMotion(
  file: DesignFile,
  rev: number,
  id: string,
  source = false,
): MotionAnswer | undefined {
  // A linked motion reads as `<kit>.<id>`, as canvas layers name it.
  const motions = effectiveMotions(file);
  const motion = motions && Object.hasOwn(motions, id) ? motions[id] : undefined;
  if (!motion) return undefined;
  return {
    rev,
    motion: {
      id,
      name: motion.name,
      ...(motion.fps !== undefined && { fps: motion.fps }),
      ...(motion.stillAt !== undefined && { stillAt: motion.stillAt }),
      ...(motion.params && Object.keys(motion.params).length > 0 && { params: motion.params }),
      ...(motion.tokens?.length && { tokens: motion.tokens }),
      codeBytes: motionCodeBytes(motion.code),
      ...(source && { code: motion.code }),
    },
    ...(!source && { source: motionSourceNote }),
  };
}

/** Bytes of component signatures an answer shows unasked; past it components are named only. */
const signatureRoom = 4 * 1024;
/** Bytes of component names an answer lists; the rest are counted. */
const namesRoom = 8 * 1024;

/** Component IDs by the library they come from. A library's ID has no spaces, so "this file"
 * and "not named" are never one. */
function componentNames(ids: readonly string[]): Record<string, string> {
  const kits = new Map<string, string[]>();
  const { taken, next } = fitting(ids, 0, namesRoom, sizeOf);
  for (const id of taken) {
    const at = id.indexOf(".");
    const kit = at < 0 ? "this file" : id.slice(0, at);
    kits.set(kit, [...(kits.get(kit) ?? []), id.slice(at + 1)]);
  }
  return {
    ...Object.fromEntries([...kits].map(([kit, names]) => [kit, names.join(", ")])),
    ...(next !== undefined && {
      "not named": `${ids.length - next} more; components: true with cursor 0 lists every one`,
    }),
  };
}

export function outline(
  file: DesignFile,
  rev: number,
  page?: string,
  cursor = 0,
  /** The newest saved Version of each file, for its links' `latestRev`. */
  latest: ReadonlyMap<string, number> = new Map(),
  /** What each library's newer saved Version changes, by kit. */
  updates: Readonly<Record<string, object>> = {},
) {
  // The file's own components, and a linked library's only where this file places them.
  const all = effectiveComponents(file) ?? {};
  const placed = placedComponents(file);
  const listed = Object.entries(all).filter(([id]) => placed.has(id));
  const signed = componentsOutline(Object.fromEntries(listed)).components ?? {};
  // Many components are named only: a task needs the properties of a few.
  const named = sizeOf(signed) > signatureRoom;
  const signs = named ? [] : Object.entries(signed);
  const unlisted = Object.keys(all).length - listed.length;
  const unlistedNote =
    unlisted > 0
      ? `${unlisted} more linked components, none placed here; outline with components: true lists every one.`
      : undefined;
  const links = file.links ?? [];
  const count = (screen: string) => links.filter((link) => link.from.screen === screen).length;
  const libraries = librariesOutline(file, latest, updates);
  const sizes = new Set(allScreens(file).map((screen) => `${screen.w}×${screen.h}`));
  const oneSize = sizes.size === 1 && allScreens(file).length > 1 ? [...sizes][0] : undefined;
  const head = {
    rev,
    screens: `${allScreens(file).length} of ${limits.screens}`,
    modes: file.tokens.modes,
    tokens: Object.keys(effectiveTokens(file).set).length,
    ...(libraries && { libraries }),
    ...(file.breakpoints && { breakpoints: file.breakpoints }),
    ...(file.data && {
      data: Object.fromEntries(
        Object.entries(file.data).map(([set, samples]) => [set, Object.keys(samples)]),
      ),
    }),
    ...(file.checks?.length && { checks: file.checks.length }),
    // Linked libraries' motions too, as `<kit>.<id>`.
    ...motionsOutline(effectiveMotions(file)),
    ...(file.start && {
      start: file.start.state ? `${file.start.screen}:${file.start.state}` : file.start.screen,
    }),
    ...(oneSize && { size: `every screen ${oneSize}` }),
    ...(named &&
      cursor === 0 && {
        components: componentNames(Object.keys(signed)),
        properties: "Components are named only; outline with components: true and find gives some.",
      }),
  };
  const pages = file.pages.filter(
    (item) =>
      page === undefined ||
      item.id === page ||
      item.name.toLowerCase() === page.trim().toLowerCase(),
  );
  const rows = pages.flatMap((item) =>
    item.screens.map((screen) => ({
      page: item.id,
      screen: {
        id: screen.id,
        name: screen.name,
        ...(!oneSize && { size: `${screen.w}×${screen.h}` }),
        layers: countNodes(screen.root),
        ...(screen.states?.length && {
          states: screen.states.map(
            (state) =>
              `${state.id}${state.ends ? " (ends)" : ""}${state.keyboard ? " (keyboard)" : ""}`,
          ),
        }),
        ...(count(screen.id) && { links: count(screen.id) }),
        ...(screen.mode && { mode: screen.mode }),
        ...(screen.ends && { ends: true as const }),
        ...(screen.ref && { ref: true as const }),
        ...(screen.widths?.length && { widths: screen.widths }),
        ...(screen.data && { data: screen.data }),
      } satisfies OutlineScreen,
    })),
  );
  // Components follow the screens on the same cursor, one signature each.
  const items: readonly (OutlineRow | readonly [string, string])[] = [...rows, ...signs];
  const frame = pages.map((item) => ({ id: item.id, name: item.name, screens: [] }));
  const room =
    answerBudget - sizeOf({ components: {}, ...head, pages: frame, unlistedNote }) - pageNote;
  const { taken: both, next } = fitting(items, cursor, room, (item) =>
    Array.isArray(item) ? sizeOf(item) : sizeOf((item as OutlineRow).screen),
  );
  const taken = both.filter((item): item is OutlineRow => !Array.isArray(item));
  const components = both.filter((item): item is readonly [string, string] => Array.isArray(item));
  const shown = new Set(taken.map((row) => row.screen.id));
  return {
    ...head,
    ...(components.length && { components: Object.fromEntries(components) }),
    ...(unlistedNote && { unlisted: unlistedNote }),
    pages: pages
      .filter(
        (item) =>
          item.screens.some(({ id }) => shown.has(id)) || (!item.screens.length && cursor === 0),
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        screens: taken.filter((row) => row.page === item.id).map((row) => row.screen),
      })),
    ...(page !== undefined &&
      pages.length === 0 && {
        note: `No page ${page}; the pages are ${file.pages.map((item) => item.name).join(", ")}.`,
      }),
    ...(next !== undefined && {
      more: `More ${next < rows.length ? "screens" : "components"} follow; outline again with cursor ${next}.`,
      cursor: next,
    }),
  };
}

/**
 * Every component, linked ones too, one signature each, paged by `cursor`; with `find`, those
 * whose ID or name has any of its words. Many are named only, until a find or a cursor asks.
 */
export function componentsList(file: DesignFile, rev: number, from?: number, find?: string) {
  const words = (find ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const wanted = Object.entries(effectiveComponents(file) ?? {}).filter(([id, item]) => {
    const said = `${id} ${item.name}`.toLowerCase();
    return !words.length || words.some((word) => said.includes(word));
  });
  if (words.length && !wanted.length)
    return { rev, components: {}, none: `No component's name has "${find?.trim()}".` };
  const signed = componentsOutline(Object.fromEntries(wanted)).components ?? {};
  if (!words.length && from === undefined && sizeOf(signed) > signatureRoom)
    return {
      rev,
      components: componentNames(Object.keys(signed)),
      properties: "Named only; add find for the properties of some, or cursor 0 for every one's.",
    };
  const { taken, next } = fitting(
    Object.entries(signed),
    from ?? 0,
    answerBudget - pageNote,
    sizeOf,
  );
  return {
    rev,
    components: Object.fromEntries(taken),
    ...(next !== undefined && {
      more: `More components follow; outline again with components: true${words.length ? ", the same find" : ""} and cursor ${next}.`,
      cursor: next,
    }),
  };
}

type Shown = { readonly id: string; readonly children?: readonly Shown[] | number };

const foldedNote =
  "Hidden layers show a count for children; read one with layer to open it. An edit that replaces its parent must send it whole.";

/**
 * The layer as read shows it: a layer below `depth` levels, or (with `fold`) one hidden in the
 * tree shown that holds others, has a count for its children. `folded` says if any was hidden.
 */
function trim(
  node: Node,
  depth: number | undefined,
  fold: boolean,
): { readonly shown: Shown; readonly folded: boolean } {
  let folded = false;
  const walk = (item: Node, left: number | undefined, top: boolean): Shown => {
    const kids = item.children;
    if (!kids) return item as Shown;
    if (fold && !top && item.hidden === true && kids.length) {
      folded = true;
      return { ...item, children: kids.length };
    }
    if (left !== undefined && left <= 1) return { ...item, children: kids.length };
    const next = kids.map((child) => walk(child, left === undefined ? undefined : left - 1, false));
    return next.some((child, index) => child !== kids[index])
      ? { ...item, children: next }
      : (item as Shown);
  };
  const shown = walk(node, depth, true);
  return { shown, folded };
}

function shownIds(node: Shown, into = new Set<string>()): Set<string> {
  into.add(node.id);
  if (Array.isArray(node.children)) for (const child of node.children) shownIds(child, into);
  return into;
}

const linkText = (link: Link) => {
  const { from, ...rest } = link;
  return {
    ...(from.layer && { layer: from.layer }),
    ...(from.state && { state: from.state }),
    ...rest,
  };
};

export type ReadAnswer = {
  readonly rev: number;
  readonly screen: {
    readonly id: string;
    readonly name: string;
    readonly w: number;
    readonly h: number | "hug";
    readonly mode?: string;
    readonly ready?: true;
    readonly widths?: readonly number[];
    readonly insets?: readonly [number, number];
  };
  readonly state?: string;
  /** The screen (and state) drawn beneath this step. */
  readonly under?: Destination;
  /** The width the tree is drawn at, when not the screen's own. */
  readonly width?: number;
  readonly tree: Shown | null;
  /** Said once when hidden layers were trimmed to a count. */
  readonly folded?: string;
  readonly states?: readonly {
    readonly id: string;
    readonly name: string;
    readonly ends?: true;
    readonly keyboard?: true | string;
  }[];
  /** Links pressed from the layers returned, and the screen's own timers and events. */
  readonly links: readonly ReturnType<typeof linkText>[];
  readonly more?: string;
  readonly cursor?: number;
};

/** Bytes a whole screen drawn out as layers takes before it stops at a depth. */
const drawnRoom = 12 * 1024;

/** The deepest a tree reads within `drawnRoom`; undefined when all of it fits. */
function depthFor(root: Node): number | undefined {
  if (sizeOf(root) <= drawnRoom) return undefined;
  let depth = 2;
  while (depth < 40 && sizeOf(trim(root, depth + 1, false).shown) <= drawnRoom) depth++;
  return depth;
}

/** One screen's tree or a subtree; a wide layer list is paged by `cursor` to stay in budget. */
export function readScreen(
  file: DesignFile,
  rev: number,
  screen: Screen,
  state?: string,
  layer?: string,
  depth?: number,
  cursor = 0,
  expand = false,
  width?: number,
): ReadAnswer {
  // Instances read compactly (of, props, over) unless asked, or a layer inside one is.
  const drawn = expand || (layer !== undefined && ownerOf(layer) !== undefined);
  // Expanded, a read shows what the board draws: instances as layers, repeats as their rows.
  // At another width, each layer reads with that width's changes laid over it (before the
  // rows are filled, as every viewer draws them).
  const wide = width !== undefined && width !== screen.w;
  const stored = expand
    ? shownAt(file, screen, { state, ...(wide && { width }) })
    : drawn
      ? drawnTree(file, screen, state)
      : stateTree(screen, state);
  const tree = wide && !expand ? atWidth(stored, file, screen.w, width) : stored;
  const root = layer === undefined ? tree : findNode(tree, layer);
  // In a state, the links that apply there (its own replace Default's); else every link.
  const own =
    state && state !== "default"
      ? linksAt(file, { screen: screen.id, state }, wide ? { width } : {})
      : (file.links ?? []).filter((link) => link.from.screen === screen.id);
  // Links from layers a shallow or compact read leaves out still count: match the drawn subtree.
  const every = drawn ? tree : drawnTree(file, screen, state);
  const linksOf = (part: Shown | null, whole: boolean) => {
    const full = part ? findNode(every, part.id) : undefined;
    const ids = full ? shownIds(full as Shown) : new Set<string>();
    return own
      .filter((link) => (link.from.layer === undefined ? whole : ids.has(link.from.layer)))
      .map(linkText);
  };
  const whole = layer === undefined;
  // A whole screen trims what the tree shown hides (menus another state or width opens); a
  // layer read or an expanded one opens.
  // A whole screen drawn out stops at the depth that fits, unless a depth is asked for.
  const fits = root && whole && expand && depth === undefined ? depthFor(root) : undefined;
  const trimmed = root ? trim(root, depth ?? fits, whole && !expand) : undefined;
  const head = {
    rev,
    screen: {
      id: screen.id,
      name: screen.name,
      w: screen.w,
      h: screen.h,
      ...(screen.mode && { mode: screen.mode }),
      ...(screen.ready && { ready: true as const }),
      ...(screen.widths?.length && { widths: screen.widths }),
      ...(screen.insets && { insets: screen.insets }),
    },
    ...(state && state !== "default" && { state }),
    ...(underOf(screen, state) && { under: underOf(screen, state) }),
    ...(wide && { width }),
    ...(trimmed?.folded && { folded: foldedNote }),
    ...(fits !== undefined && {
      folded: `Drawn ${fits} levels deep; deeper layers show a count for children. Read one with layer to open it, or give depth.`,
    }),
    ...(Object.keys(picksFor(screen, state)).length > 0 && { data: picksFor(screen, state) }),
    ...(screen.states?.length && {
      states: screen.states.map((item) => ({
        id: item.id,
        name: item.name,
        ...(item.ends && { ends: true as const }),
        ...(item.keyboard && { keyboard: item.keyboard }),
      })),
    }),
  };
  if (!root || !trimmed) return { ...head, tree: null, links: linksOf(null, whole) };
  const { shown } = trimmed;
  const full = { ...head, tree: shown, links: linksOf(shown, whole) };
  if (cursor === 0 && sizeOf(full) <= answerBudget) return full;
  const kids = Array.isArray(shown.children) ? shown.children : [];
  const frame: Shown = { ...shown, children: [] };
  const room = answerBudget - sizeOf({ ...head, tree: frame, links: linksOf(frame, whole) });
  const { taken, next } = fitting(
    kids,
    cursor,
    room - pageNote,
    (child) => sizeOf(child) + sizeOf(linksOf(child, false)),
    (child) =>
      Array.isArray(child.children) ? { ...child, children: child.children.length } : child,
  );
  const part: Shown = { ...shown, children: taken };
  return {
    ...head,
    tree: part,
    links: linksOf(part, whole),
    ...(next !== undefined && {
      more: `The layers of ${root.id} go on; read again with cursor ${next}.`,
      cursor: next,
    }),
  };
}

/** The library a file's own token repeats unchanged (it changes nothing), if any. */
function unchangedFrom(file: DesignFile, name: string): string | undefined {
  const from = tokenProvenance(file, name);
  if (from?.kind !== "overrides") return undefined;
  const own = ownParts(file).tokens.set[name];
  const theirs = file.libraries?.[from.kit]?.tokens?.[name];
  const same =
    own !== undefined &&
    theirs !== undefined &&
    isDeepStrictEqual(
      { type: own.type, value: own.value, modes: own.modes },
      { type: theirs.type, value: theirs.value, modes: theirs.modes },
    );
  return same ? from.kit : undefined;
}

export function tokensAnswer(
  file: DesignFile,
  query: string | undefined,
  cursor = 0,
  /** List the file's tokens that repeat their library's values too. */
  unchanged = false,
) {
  // Uses in the file's own components count too: a library's tokens are used there.
  const uses = tokenUses([
    ...allScreens(file).map((screen) => ({ screen: screen.id, root: screen.root })),
    ...Object.entries(file.components ?? {}).map(([id, component]) => ({
      screen: id,
      root: component.root,
    })),
  ]);
  // Linked libraries' tokens too: `from` the kit, or `overrides` where the file's own wins.
  const tokens = effectiveTokens(file);
  const matching = Object.keys(tokens.set)
    .filter((name) => !query || name.includes(query.toLowerCase()))
    .sort();
  const same = new Map(
    unchanged ? [] : matching.map((name) => [name, unchangedFrom(file, name)] as const),
  );
  const names = matching.filter((name) => same.get(name) === undefined);
  const repeated = matching.length - names.length;
  const page = names.slice(cursor, cursor + 200);
  const kits = [...new Set([...same.values()].filter((kit) => kit !== undefined))].join(", ");
  return {
    modes: tokens.modes,
    tokens: Object.fromEntries(
      page.map((name) => {
        const token = tokens.set[name];
        const values =
          token?.modes && tokens.modes.length > 1
            ? Object.fromEntries(tokens.modes.map((mode) => [mode, tokenValue(tokens, name, mode)]))
            : { value: tokenValue(tokens, name, tokens.modes[0] ?? "") };
        const from = tokenProvenance(file, name);
        return [
          name,
          {
            type: token?.type,
            ...values,
            ...(from?.kind === "library" && { from: from.kit }),
            ...(from?.kind === "overrides" && { overrides: from.kit }),
            ...(uses.get(name)?.length && { uses: uses.get(name)?.length }),
          },
        ];
      }),
    ),
    ...(repeated > 0 &&
      cursor === 0 && {
        unchanged: `${repeated} the same as their library's (${kits}); unchanged: true lists them.`,
      }),
    ...(names.length > cursor + 200 && {
      more: `${names.length - cursor - 200} more tokens; read them with cursor ${cursor + 200}.`,
      cursor: cursor + 200,
    }),
  };
}

// ---- kit -----------------------------------------------------------------

const kindNotes: Record<FieldSpec["kind"], string> = {
  text: "text",
  bool: "true|false",
  number: "number",
  dim: "px or {token}",
  size: '"hug"|"fill"|px|{token}',
  pad: "px | [v,h] | [t,h,b] | [t,r,b,l]",
  margin: "like pad; negative pulls into the neighbours' room",
  radius: "px | [tl,tr,br,bl]",
  color: "#hex|rgb()|{color}",
  paint: "colour | gradient | {color} | up to 4 stacked [top, …, bottom]",
  shadow: '"x y blur spread colour, …" (colour may be {color.x}, per mode) | {shadow}',
  font: "{typography token}",
  family: "font name | {fontFamily}",
  weight: "100–900 | {fontWeight}",
  enum: "",
  icon: "icon name (kit icons)",
  asset: 'picture ID (op asset), or one per mode {"light":id,"dark":id}',
  svg: "safe inline SVG shapes (<path>, <circle>, <rect>, <defs>, gradients; supports {color.x} tokens)",
  viewBox: '"x y w h" (default "0 0 24 24")',
  safe: 'true|"top"|"bottom": pads by the safe areas',
  scroll:
    'true|false|px|"end": the frame scrolls; px or "end" shows it scrolled that far (a state of a long page)',
  at: '{"desk":{"dir":"row"}}: fields from a breakpoint up',
  runs: 'words in more than one style: ["plain words",{"text":"bold","weight":600},{"text":".pptx","family":"JetBrains Mono","chip":"{color.raised}"}]; style keys weight, family, size, fill (the words\' colour), italic, chip (a ground with a radius); joined they are text, so give runs alone and text follows (up to 200)',
  series:
    '1–60 numbers [12,24,18] or 1–6 named series [{"name":"In","values":[12,24],"color":"{color.accent}"}]',
  labels: 'short text labels ["Mon","Tue","Wed"] (up to 60)',
  motion:
    "CSS keyframe loop (none|spin|pulse|float|shimmer) on normal layers, or a motion ID from doc.motions on canvas layers",
  params:
    '{ "shape": "galaxy", "voice": 0.4, "pointing": false }: parameters passed to a canvas motion',
};

/** Fields whose effect their kind doesn't say. */
const fieldNotes: Readonly<Record<string, string>> = {
  blur: "px or {token}; backdrop blur (frosted glass behind a translucent fill)",
  saturate: "0–3; backdrop saturation multiplier (e.g. 1.8 for vibrant glass, composes with blur)",
  bright: "0–2; backdrop brightness multiplier (composes with blur)",
  grain: "0–1; subtle procedural film-grain overlay (0.04–0.12 for tactile cards)",
  blend:
    "normal|multiply|screen|overlay|soft-light|darken|lighten|plus-lighter; CSS mix-blend-mode",
  scrim:
    "colour | gradient | {color}; backdrop behind an overlay frame or readability scrim over an image",
  prompt: "short image brief for an unfilled picture slot (shown until src is supplied)",
  motion:
    "none|spin|pulse|float|shimmer on normal layers; motion ID from doc.motions on canvas layers",
  stillAt:
    "seconds; deterministic timestamp for stills and look captures on canvas layers (default 0)",
  cols: "1–12 equal grid columns (sets CSS Grid with gap)",
  minCol: "px or {token}; responsive auto-fill CSS Grid columns of at least this width",
  dropShadow:
    '"x y blur colour, …" (colour may be {color.x}); contour drop-shadow for transparent PNGs and vectors',
  value: 'words; switch "on"|"off"; segmented the chosen label; progress and slider "0" to "100"',
  invalid: "true|false; true draws the field's edge in {color.danger}",
  top: "px from the parent frame's top edge (not the screen's), negative outside it; any pin frees the layer",
  opacity: "0–1 | {number} (differs by mode)",
  rotate: "degrees about the centre; the layout keeps its unturned place",
  remember: "a name; Try it keeps what was typed under it",
  shows: "a remembered name; the text shows what was typed there",
  repeat: "a data set's name; the frame draws its first layer once per row",
};

function fieldsAnswer() {
  const describe = (name: string): string => {
    const spec = fields[name as keyof typeof fields] as FieldSpec;
    return (
      fieldNotes[name] ??
      (spec.kind === "enum" ? (spec.values ?? []).join("|") : kindNotes[spec.kind])
    );
  };
  const types = nodeTypes.filter((type) => type !== "instance");
  const common = fieldsFor("frame").filter((name) =>
    types.every((type) => fieldsFor(type).includes(name)),
  );
  const names = [...new Set(types.flatMap((type) => fieldsFor(type)))];
  // Each field is explained once, those that take the same values together.
  const alike = new Map<string, string[]>();
  for (const name of names) {
    const says = describe(name);
    alike.set(says, [...(alike.get(says) ?? []), name]);
  }
  return {
    types: {
      every: common.join(", "),
      ...Object.fromEntries(
        types.map((type) => [
          type,
          fieldsFor(type)
            .filter((name) => !common.includes(name))
            .join(", "),
        ]),
      ),
      instance: "its component's props, slots and overrides: kit components",
    } as Readonly<Record<string, string>>,
    fields: Object.fromEntries([...alike].map(([says, list]) => [list.join(", "), says])),
    notes: [
      "Only frames hold children, and an instance whose component has a slot. A screen's root is a frame of the device size.",
      "Frames lay out by flex: dir column (default) or row; align is the cross axis, justify the main axis.",
      "w/h fill grows along the parent's direction and stretches across it; hug fits content; px is fixed.",
      "Any of top/right/bottom/left pins a layer free inside its parent, above its unpinned text and icon siblings (put words in a frame). sticky pins a bar while the screen scrolls.",
      "overlay center|top|bottom|full draws a frame over the whole screen on its scrim (dialogs, sheets, scanners); the screen's under draws the page it covers.",
      "leading below 5 is a multiple of size, else px. tracking is in em. lines clamps with an ellipsis.",
      "Layers without id get one from their text. Values may be {token} references; read tokens for names.",
      "CSS names are accepted and renamed (padding→pad, background→fill, fontSize→size, borderRadius→radius).",
      "Phones draw safe areas (status bar, home indicator); safe pads a frame by them. A state with keyboard shows the keyboard above its field.",
      'Styled words: {"op":"set","screen":"s","layers":["intro"],"fields":{"runs":[{"text":"From a template","weight":600}," starts one from a ",{"text":".pptx","family":"{font.mono}","chip":"{color.raised}"}]}}. Setting text alone keeps each run where the change falls inside one; runs:null makes the words plain.',
      'Sample data: a frame with repeat:"plants" draws its first layer per row; inside it text, placeholder, value and label bind fields with {data.name}. Rows come from op data; a screen picks a sample with data:{"plants":"many"}.',
    ],
  };
}

/** Ops the whole guide only names: each one's format comes with query. */
const rareOps: ReadonlySet<string> = new Set([
  "refs",
  "page",
  "remove_page",
  "link_library",
  "unlink_library",
  "rename_token",
  "breakpoints",
  "data",
  "remove_data",
  "check",
  "remove_check",
  "journey",
  "remove_journey",
  "restore",
  "take_back",
  "asset",
  "motion",
  "remove_motion",
]);

const opsAnswer = {
  notes:
    "Send one ops array; nothing is kept unless every op and the result are valid. Writing a layer whose id exists replaces it; untouched layers keep their IDs. Name (id) every layer a state or link will change. Add state to an op to change only that state. Component ops: kit components.",
  ops: {
    screen:
      '{"op":"screen","id":"pair","name":"Pair","page"?:"p1","w"?:390,"h"?:844|"hug","x"?,"y"?,"root"?:{frame…},"mode"?,"ends"?,"widths"?:[390,768,1280],"insets"?:[47,34],"from"?:screenToCopy,"under"?:{"screen":"settings","state"?}|null} — add, replace root, rename, resize, move page; widths are drawn beside it; from, for a new screen, copies another: layers (states too, unless root is given) and outgoing links; under draws that screen (same width) beneath this one, for a sheet or menu over a page; reference pictures: refs',
    refs: '{"op":"screen","id":"pair","ref"?:asset,"refs"?:{"default/light":asset,"default/dark":asset,"failed/dark":asset,"old":null},"refNotes"?:{"default/dark":{"ignore"?:[[x,y,w,h]],"changing"?:["clock"],"specks"?:true,"scale"?:2},"old":null}} — reference pictures by state/mode for look against; refNotes say what about one never compares (ignore areas, changing layers, moving specks) and its scale',
    remove_screen: '{"op":"remove_screen","id":"pair"}',
    page: '{"op":"page","id":"settings","name":"Settings","at"?:1}',
    remove_page: '{"op":"remove_page","id":"settings"}',
    layer:
      '{"op":"layer","screen":"pair","state"?,"parent"?:"root","at"?:0,"node":{…}} — insert or replace a subtree',
    set: '{"op":"set","screen":"pair","state"?,"at"?:"desk","layers":["title"],"fields":{"text":"Matter","size":null}} — null removes a field; at changes it from that breakpoint up; "component":"dock" in place of screen sets layers inside that component, every instance with it',
    remove: '{"op":"remove","screen":"pair","state"?,"layers":["hint"]}',
    move: '{"op":"move","screen":"pair","state"?,"layer":"hint","parent":"col","at"?:0}',
    duplicate:
      '{"op":"duplicate","screen":"pair","state"?,"layers":["card"],"after"?:"card"} — each copy follows its layer (or after); fresh IDs, named in the answer',
    state:
      '{"op":"state","screen":"pair","id":"failed","name":"Failed","from"?:"other-state","ends"?:true,"keyboard"?:true|"field-id","under"?:{"screen","state"?}|null}',
    remove_state: '{"op":"remove_state","screen":"pair","id":"failed"}',
    link: '{"op":"link","from":{"screen":"pair","state"?,"layer"?:"scan"},"on"?:"press"|"after"|"event","after"?:ms,"event"?:"Code read","label"?,"kind"?:"success"|"failure"|"choice","transition"?:"instant"|"fade"|"push"|"sheet"|"modal"|"pop","to":{"screen":"scanner","state"?}|"back"|null} — null finishes',
    unlink: '{"op":"unlink","from":{"screen":"pair","layer"?:"scan"},"on"?,"event"?,"label"?}',
    link_library:
      '{"op":"link_library","id":"matter","from":"Matter Design System","version"?:12} — another file (ID or title) as a library at a Version saved on purpose (else its newest saved one; a file never saved links as it is, its first saved Version); components draw as "of":"matter.button", motions play as "motion":"matter.nucleus", tokens join yours (yours win on a name), and modes it has that yours lacks are added; again with a newer version updates it',
    unlink_library:
      '{"op":"unlink_library","id":"matter","keep"?:"used"|"none"} — used (default) copies the components, motions and tokens this file uses into it first; none refuses while anything uses them',
    tokens:
      '{"op":"tokens","modes"?:["light","dark"],"set":{"color.text":{"type":"color","modes":{"light":"#000","dark":"#c0caf5"}},"space.4":{"type":"dimension","value":16},"old.name":null}} — types: color, dimension, number, fontFamily, fontWeight, typography {family,size,weight,leading,tracking}, shadow "x y blur spread colour, …"',
    rename_token:
      '{"op":"rename_token","from":"color.ink","to":"color.text"} — renames it everywhere it is used; refused if to exists',
    start: '{"op":"start","screen":"pair","state"?}',
    breakpoints:
      '{"op":"breakpoints","set":{"tablet":768,"desk":1280,"old":null}} — named widths; layers change from each one up (set with at)',
    replace:
      '{"op":"replace","find":"Sign in"|"{color.ink}","with":"Log in"|"{color.text}","page"?,"screen"?} — every use in scope (outline find lists them); all or nothing',
    brief:
      '{"op":"brief","goals"?:["Pair in one step"],"tone"?:"Quiet"|null,"decision"?:"Kept the dock: asked for"} — goals and tone replace; a decision line is added as yours',
    data: '{"op":"data","id":"plants","samples":{"none":[],"one":[{"name":"Fern","due":"Today"}],"many":[…],"long":[…],"invalid":[…]}} — rows are flat (text, number, true/false); replaces the set. A screen or state op picks one: "data":{"plants":"long"} (null unpicks); unpicked shows the first',
    remove_data: '{"op":"remove_data","id":"plants"}',
    check:
      '{"op":"check","id":"save-shown","says":"The Save button is never hidden","scope":{"screen":"add","state"?},"expect":{"layer":"save","visible"?:true,"text"?:"Save","pressable"?:true,"minW"?:44,"minH"?:44,"contrast"?:4.5,"reachable"?:true}} — try runs it over every state, mode and sample; never blocks',
    remove_check: '{"op":"remove_check","id":"save-shown"}',
    journey:
      '{"op":"journey","id":"fail-retry-home","name":"Fail, retry, home","from":{"screen":"pair","state"?},"steps":[{"press":"paste"},{"expect":{"screen":"pair","state":"failed"}},{"type":"Mira","into":"name"},{"event":"Code read"},{"wait":2000},{"back":true},{"expect":{"screen":"home","layer"?:"hi","text"?:"Hi Mira","finished"?:true}}]} — a test replay runs; press and into name layers of the last expected step',
    remove_journey: '{"op":"remove_journey","id":"fail-retry-home"}',
    restore:
      '{"op":"restore","version":5} — first in the batch: that saved Version (outline versions: true) comes back as a new revision; later ops change it; nothing in the history goes',
    take_back:
      '{"op":"take_back","option"?:"B · Bold"} — alone in the batch: withdraws your own waiting change, or that one option; the person is told; what they kept stays; once nothing of yours waits, your next edits apply directly',
    asset:
      '{"op":"asset","id"?:"qr","name":"qr.png","data":"<base64>"} or {"op":"asset","id"?:"qr","path":"/full/path/qr.png"} (path for big or many pictures: the person approves the files once per batch; attachments need no yes) — answers the ID to use in src or ref: the id you chose, in this batch and later ones: [{"op":"asset","id":"qr",…},{"op":"screen","id":"pair","refs":{"default":"qr"}}]',
    motion:
      '{"op":"motion","id":"nucleus","name":"Nucleus","code":"export default function mount(canvas, initial, kit) { … }","fps"?:30,"stillAt"?:0,"tokens"?:["color.accent"],"params"?:{"shape":{"kind":"choice","options":["galaxy","blackHole"],"default":"galaxy"}}} or with "path":"/full/path/motion.js" (up to 64 KB UTF-8; max 64 motions/file)',
    remove_motion:
      '{"op":"remove_motion","id":"nucleus"} — refuses while referenced by a canvas layer',
  },
  example: [
    {
      op: "screen",
      id: "pair",
      name: "Pair",
      root: {
        type: "frame",
        fill: "{color.window}",
        pad: [112, 24],
        gap: 16,
        children: [
          { type: "text", text: "Matter", font: "{type.title}", color: "{color.text-strong}" },
          {
            id: "scan",
            type: "frame",
            h: 48,
            pad: [0, 14],
            justify: "center",
            radius: 4,
            fill: "{color.accent}",
            children: [
              {
                type: "text",
                text: "Scan the code",
                font: "{type.button}",
                color: "{color.on-accent}",
              },
            ],
          },
        ],
      },
    },
    { op: "link", from: { screen: "pair", layer: "scan" }, to: { screen: "scanner" } },
  ],
};

/** Ready layers to copy into a node, built from the Matter starter's tokens. */
export const parts: Record<string, { note: string; node: Node }> = {
  "matter/button-primary": {
    note: "Matter primary button (48 tall).",
    node: {
      id: "button",
      type: "frame",
      h: 48,
      minW: 48,
      pad: [0, 14],
      align: "center",
      justify: "center",
      radius: "{radius.sm}",
      fill: "{color.accent}",
      children: [
        {
          id: "button-label",
          type: "text",
          text: "Continue",
          font: "{type.button}",
          color: "{color.on-accent}",
        },
      ],
    },
  },
  "matter/button-quiet": {
    note: "Matter quiet button: no fill or border, secondary text.",
    node: {
      id: "quiet",
      type: "frame",
      h: 48,
      pad: [0, 14],
      align: "center",
      justify: "center",
      radius: "{radius.sm}",
      w: "hug",
      children: [
        {
          id: "quiet-label",
          type: "text",
          text: "Cancel",
          font: "{type.button}",
          color: "{color.text-secondary}",
        },
      ],
    },
  },
  "matter/button-danger": {
    note: "Matter danger button: outlined in danger.",
    node: {
      id: "danger",
      type: "frame",
      h: 48,
      pad: [0, 14],
      align: "center",
      justify: "center",
      radius: "{radius.sm}",
      stroke: "{color.danger-line}",
      w: "hug",
      children: [
        {
          id: "danger-label",
          type: "text",
          text: "Remove",
          font: "{type.button}",
          color: "{color.danger}",
        },
      ],
    },
  },
  "matter/field": {
    note: "Matter text field; set invalid and stroke {color.danger} for an error state.",
    node: {
      id: "field",
      type: "field",
      h: 48,
      w: "fill",
      pad: [8, 10],
      radius: "{radius.sm}",
      stroke: "{color.border}",
      fill: "{color.sunken}",
      font: "{type.field}",
      color: "{color.text}",
      placeholder: "Pairing link",
    },
  },
  "matter/dots": {
    note: "Matter working dots (three 4 px dots).",
    node: { id: "dots", type: "dots", size: 4, color: "{color.text-secondary}" },
  },
  "matter/progress": {
    note: "Matter progress bar (3 px).",
    node: {
      id: "progress",
      type: "progress",
      w: "fill",
      h: 3,
      radius: 2,
      fill: "{color.raised}",
      color: "{color.accent}",
      value: "40",
    },
  },
  "matter/status-dot": {
    note: "A 6 px status dot.",
    node: { id: "status", type: "frame", w: 6, h: 6, radius: 999, fill: "{color.ok}" },
  },
  "matter/card": {
    note: "Pressable two-line card (engine or permission choice).",
    node: {
      id: "card",
      type: "frame",
      dir: "row",
      gap: 12,
      pad: 14,
      radius: 14,
      stroke: "{color.border-subtle}",
      fill: "{color.tint}",
      children: [
        { id: "card-icon", type: "icon", icon: "bot", size: 24, color: "{color.text-strong}" },
        {
          id: "card-text",
          type: "frame",
          gap: 4,
          w: "fill",
          children: [
            {
              id: "card-title",
              type: "text",
              text: "Title",
              font: "{type.section}",
              color: "{color.text-strong}",
            },
            {
              id: "card-detail",
              type: "text",
              text: "Detail",
              font: "{type.small}",
              color: "{color.text-secondary}",
            },
          ],
        },
      ],
    },
  },
};

/** Logos other than Matter's are their owners' marks, so a design brings its own picture. */
const iconBrands = `Matter's glyphs are matter:* (${matterIconNames.join(", ")}). Others' logos (Claude, Codex…) aren't icons: add the SVG or PNG (op asset), draw it as an image layer.`;

export function kitAnswer(topic?: string, query?: string) {
  switch (topic) {
    case undefined:
      return {
        topics: {
          fields: `layer types and fields (${Object.keys(fields).length})`,
          ops: `edit op formats (${Object.keys(opsAnswer.ops).length}) with an example`,
          icons: `search ${iconCount} icons with query`,
          fonts: `${new Set(fonts.map((font) => font.family)).size} bundled font families`,
          parts: `ready layers to copy (${Object.keys(parts).length})`,
          components: "reusable frames: props, variants, slots, overrides; with an example",
          motions:
            "live WebGL2 / Canvas motion modules: ES module contract, MotionKit, canvas layers and ops",
          starters: `token sets for new files (${starterNames.length})`,
        },
        limits: `${limits.screens} screens a file, ${limits.states} states a screen; ${limits.layers} layers a screen, ${limits.depth} deep; ${limits.text} characters a text`,
      };
    case "fields": {
      const full = fieldsAnswer();
      if (!query?.trim()) return full;
      const terms = query
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
      // A term naming a type brings that type's fields; the others find fields by name or by
      // meaning: a short one as a whole word of it, a single letter by name alone.
      const meets = (term: string, name: string, says: string) =>
        name === term ||
        (term.length > 2 && name.includes(term)) ||
        (term.length > 1 && says.split(/[^a-z0-9]+/).includes(term)) ||
        (term.length > 3 && says.includes(term));
      const typed = terms.filter((term) => Object.hasOwn(full.types, term));
      const words = terms.filter((term) => !typed.includes(term));
      const wanted = new Set(typed.flatMap((type) => (full.types[type] ?? "").split(", ")));
      const found = Object.entries(full.fields).flatMap(([list, says]) => {
        const names = list
          .split(", ")
          .filter(
            (name) =>
              wanted.has(name) ||
              words.some((term) => meets(term, name.toLowerCase(), says.toLowerCase())),
          );
        return names.length ? [[names.join(", "), says] as const] : [];
      });
      return found.length || typed.length
        ? {
            ...(typed.length && {
              types: Object.fromEntries(typed.map((type) => [type, full.types[type]])),
            }),
            fields: Object.fromEntries(found),
          }
        : {
            types: Object.keys(full.types).filter((type) => type !== "every"),
            none: `No field matches "${query.trim()}"; query a field or type name, or leave query out for the whole guide.`,
          };
    }
    case "ops": {
      if (!query?.trim()) {
        const usual = Object.fromEntries(
          Object.entries(opsAnswer.ops).filter(([name]) => !rareOps.has(name)),
        );
        return {
          notes: opsAnswer.notes,
          ops: usual,
          more: `Also, by query: ${[...rareOps].join(", ")}.`,
          example: opsAnswer.example,
        };
      }
      const terms = query
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
      const all = Object.entries(opsAnswer.ops);
      const named = all.filter(([name]) =>
        terms.some(
          (term) =>
            name === term ||
            name
              .replace(/^un/, "")
              .split("_")
              .some((part) => part === term || `${part}s` === term),
        ),
      );
      // No op is called that: those whose format has the word, as `mode` in tokens and screen.
      const found = named.length
        ? named
        : all.filter(([, format]) => terms.some((term) => format.toLowerCase().includes(term)));
      return found.length
        ? { notes: opsAnswer.notes, ops: Object.fromEntries(found) }
        : { none: `No op matches "${query.trim()}".`, ops: Object.keys(opsAnswer.ops) };
    }
    case "components":
      return componentsKit;
    case "motions":
      return {
        notes: [
          'A motion is one self-contained ES module (up to 64 KB UTF-8, max 64 per file): no import, import() or export … from. It runs in its own Worker on an OffscreenCanvas (WebGL2 or 2D), with no DOM, network or storage; document.createElement("canvas") is the only document, and canvas.style takes writes but does nothing.',
          "Contract: export default function mount(canvas, initial, kit) { return { frame(state) {}, dispose() {} }; }",
          "state = { t, dt, still, width, height, dpr, mode, light, tokens, params }. When still is true, draw the deterministic frame at state.t.",
          "kit provides zero-dep primitives matching Matter: seeded(seed), rgb(css), mix(a, b, k), fromOklch(l, c, h), hueOf(css).",
          'Draw a motion with a canvas layer: { "id": "mark", "type": "canvas", "motion": "nucleus", "w": 112, "h": 64, "params": { "shape": "galaxy" }, "stillAt": 0 }.',
          "Component props (variant with layer, toggle, number) targeting a canvas layer merge directly into its params.",
          "read with motion: id returns its source, params and bound tokens.",
        ],
        ops: {
          motion: opsAnswer.ops.motion,
          remove_motion: opsAnswer.ops.remove_motion,
        },
        limits: {
          maxMotions: limits.motions,
          maxCodeBytes: limits.motionCodeBytes,
          fps: "1..60 (default 30)",
          stillAt: "0..3600s (default 0)",
        },
        example: {
          op: "motion",
          id: "pulse-dot",
          name: "Pulse Dot",
          fps: 30,
          stillAt: 0,
          tokens: ["color.accent"],
          params: {
            radius: { kind: "number", min: 4, max: 32, step: 1, default: 12 },
          },
          code: 'export default function mount(canvas, initial, kit) {\n  const ctx = canvas.getContext("2d");\n  return {\n    frame(state) {\n      if (!ctx) return;\n      const [r, g, b] = kit.rgb(state.tokens["color.accent"] || "#6366f1");\n      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);\n      ctx.clearRect(0, 0, state.width, state.height);\n      const rad = Number(state.params.radius || 12) * (state.still ? 1 : 0.85 + 0.15 * Math.sin(state.t * 3));\n      ctx.fillStyle = "rgb(" + r + "," + g + "," + b + ")";\n      ctx.beginPath();\n      ctx.arc(state.width / 2, state.height / 2, rad, 0, Math.PI * 2);\n      ctx.fill();\n    },\n    dispose() {},\n  };\n}',
        },
      };
    case "icons": {
      if (!query)
        return {
          hint: "Give query, like arrow up, or comma-separated terms: search, settings, close.",
          brands: iconBrands,
        };
      if (query.includes(",")) {
        const { groups, omitted } = searchIconGroups(query, 8);
        return {
          icons: groups,
          ...(omitted.length > 0 && {
            omitted: `Only the first 16 terms ran; skipped: ${omitted.join(", ")}`,
          }),
          ...(Object.values(groups).some((found) => !(found as readonly unknown[]).length) && {
            brands: iconBrands,
          }),
        };
      }
      const icons = searchIcons(query, 30);
      const words = query.trim().split(/\s+/);
      if (icons.length) return { icons };
      if (words.length < 2) return { icons, brands: iconBrands };
      // Several names in one query: each word on its own, keyed by the word that found them.
      const each = searchIconGroups(words.join(","), 8);
      return {
        icons: each.groups,
        note: "Nothing matched every word; each word alone.",
        ...(each.omitted.length > 0 && {
          omitted: `Only the first 16 words ran; skipped: ${each.omitted.join(", ")}`,
        }),
        ...(Object.values(each.groups).some((found) => !(found as readonly unknown[]).length) && {
          brands: iconBrands,
        }),
      };
    }
    case "fonts":
      return {
        families: [
          ...new Map(
            fonts.map((font) => [
              font.family,
              `${font.category}, ${font.weight.join("–")}${fonts.some((f) => f.family === font.family && f.style === "italic") ? ", italic" : ""}`,
            ]),
          ).entries(),
        ].map(([family, note]) => `${family} (${note})`),
      };
    case "parts":
      return query && parts[query]
        ? parts[query]
        : {
            parts: Object.fromEntries(
              Object.entries(parts).map(([name, part]) => [name, part.note]),
            ),
            hint: "Give query with a part name to read its layers.",
          };
    case "starters":
      return query && query in starters
        ? starters[query as keyof typeof starters].tokens
        : {
            starters: Object.fromEntries(
              starterNames.map((name) => [
                name,
                `${starters[name].label} (${starters[name].tagline}): ${Object.keys(starters[name].tokens.set).length} tokens, light and dark`,
              ]),
            ),
          };
  }
}

export function screenOf(file: DesignFile, id: string) {
  return screenById(file, id);
}
