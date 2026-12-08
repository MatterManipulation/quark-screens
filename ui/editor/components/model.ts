// Pure view-model helpers for the Components Sheet, linked library picker, and library update review.
import { allScreens, screenById } from "../../../src/model/edit.js";
import { matterIconNames } from "../../../src/model/icons.js";
import { kitIdPattern } from "../../../src/model/libraries.js";
import { freeId } from "../../../src/model/library-parts.js";
import {
  effectiveComponents,
  effectiveMotions,
  effectiveTokens,
  libraryComponentId,
  splitLibraryId,
  withLibraries,
} from "../../../src/model/library-view.js";
import type { Op } from "../../../src/model/op-types.js";
import { keyboardPaint, starterPaint } from "../../../src/model/paint.js";
import { makeResolver, resolveToken } from "../../../src/model/tokens.js";
import type {
  Component,
  DesignFile,
  LinkedLibrary,
  Motion,
  Node,
  Prop,
  PropValue,
  Screen,
} from "../../../src/model/types.js";
import { isColorLiteral } from "../../../src/model/validate.js";
import type { FileSummary, PartWire } from "../../../src/service.js";

type SheetParts = Pick<DesignFile, "components" | "motions" | "libraries">;

/** Local and linked components and motions in a file: what `Components · N` counts. */
export function totalComponentCount(doc: SheetParts): number {
  return (
    Object.keys(effectiveComponents(doc) ?? {}).length +
    Object.keys(effectiveMotions(doc) ?? {}).length
  );
}

/** Whether the sidebar shows the Components row (any local/linked component or motion, or a linked library). */
export function hasComponentsSheet(doc: SheetParts): boolean {
  return totalComponentCount(doc) > 0 || Object.keys(doc.libraries ?? {}).length > 0;
}

/** A pure Design System file (no screens; a component, motion or linked library) opens on Components. */
export function isPureDesignSystem(doc: DesignFile): boolean {
  return allScreens(doc).length === 0 && hasComponentsSheet(doc);
}

export type SheetComponent = {
  readonly id: string;
  readonly sourceId: string;
  readonly component: Component;
  readonly kit?: string;
  readonly library?: LinkedLibrary;
};

export type ComponentGroup = {
  readonly key: string;
  readonly title: string;
  readonly kit?: string;
  readonly library?: LinkedLibrary;
  readonly items: readonly SheetComponent[];
};

/** Components grouped into Local first, then one group per linked library. */
export function componentGroups(doc: DesignFile, query = ""): readonly ComponentGroup[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (item: SheetComponent, groupTitle: string): boolean => {
    if (!words.length) return true;
    const hay = [
      item.component.name,
      item.id,
      item.sourceId,
      item.kit ?? "local",
      groupTitle,
      ...Object.keys(item.component.props ?? {}),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => hay.includes(word));
  };

  const groups: ComponentGroup[] = [];
  const localItems: SheetComponent[] = Object.entries(doc.components ?? {})
    .map(([id, component]) => ({ id, sourceId: id, component }))
    .sort((a, b) => compareSpecimens(a.component, b.component))
    .filter((item) => matches(item, "Local"));
  if (localItems.length > 0) {
    groups.push({ key: "local", title: "Local", items: localItems });
  }

  for (const [kit, library] of Object.entries(doc.libraries ?? {})) {
    const items: SheetComponent[] = Object.entries(library.components ?? {})
      .map(([sourceId, component]) => ({
        id: libraryComponentId(kit, sourceId),
        sourceId,
        component,
        kit,
        library,
      }))
      .sort((a, b) => compareSpecimens(a.component, b.component))
      .filter((item) => matches(item, library.title));
    if (items.length > 0) {
      groups.push({
        key: `lib:${kit}`,
        title: library.title,
        kit,
        library,
        items,
      });
    }
  }
  return groups;
}

export type SheetMotion = {
  readonly id: string;
  readonly sourceId: string;
  readonly motion: Motion;
  readonly kit?: string;
  readonly library?: LinkedLibrary;
};

export type MotionGroup = {
  readonly key: string;
  readonly title: string;
  readonly kit?: string;
  readonly library?: LinkedLibrary;
  readonly items: readonly SheetMotion[];
};

/** Motions grouped into Local first, then one group per linked library (`<kit>.<id>`). */
export function motionGroups(doc: DesignFile, query = ""): readonly MotionGroup[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (item: SheetMotion, groupTitle: string) =>
    !words.length ||
    words.every((word) =>
      [
        item.motion.name,
        item.id,
        item.kit ?? "local",
        groupTitle,
        ...Object.keys(item.motion.params ?? {}),
      ]
        .join(" ")
        .toLowerCase()
        .includes(word),
    );
  const byName = (a: SheetMotion, b: SheetMotion) => a.motion.name.localeCompare(b.motion.name);
  const groups: MotionGroup[] = [];
  const local = Object.entries(doc.motions ?? {})
    .map(([id, motion]) => ({ id, sourceId: id, motion }))
    .sort(byName)
    .filter((item) => matches(item, "Local"));
  if (local.length) groups.push({ key: "local", title: "Local", items: local });
  for (const [kit, library] of Object.entries(doc.libraries ?? {})) {
    const items = Object.entries(library.motions ?? {})
      .map(([sourceId, motion]) => ({
        id: libraryComponentId(kit, sourceId),
        sourceId,
        motion,
        kit,
        library,
      }))
      .sort(byName)
      .filter((item) => matches(item, library.title));
    if (items.length) groups.push({ key: `lib:${kit}`, title: library.title, kit, library, items });
  }
  return groups;
}

/** A motion ID the file doesn't have yet: `base`, else `base-2`, `base-3`… */
export function freeMotionId(doc: Pick<DesignFile, "motions">, base: string): string {
  return freeId(base, new Set(Object.keys(doc.motions ?? {})));
}

/** The `motion` op that copies a linked motion into the file as its own, under a free ID. */
export function copyMotionOp(doc: DesignFile, item: SheetMotion): Op {
  const { motion } = item;
  return {
    op: "motion",
    id: freeMotionId(doc, item.sourceId),
    name: motion.name,
    code: motion.code,
    ...(motion.fps !== undefined && { fps: motion.fps }),
    ...(motion.stillAt !== undefined && { stillAt: motion.stillAt }),
    ...(motion.tokens !== undefined && { tokens: motion.tokens }),
    ...(motion.params !== undefined && { params: motion.params }),
  };
}

export type VariantProp = {
  readonly name: string;
  readonly options: readonly string[];
  readonly default: string;
};

export type InteractiveProp =
  | {
      readonly kind: "variant";
      readonly name: string;
      readonly options: readonly string[];
      readonly default: string;
    }
  | { readonly kind: "toggle"; readonly name: string; readonly default: boolean }
  | {
      readonly kind: "number";
      readonly name: string;
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly default: number;
    };

const matterIconSet = new Set(matterIconNames);

/** Collect `matter:*` glyphs referenced anywhere in the file's screens, components, or libraries. */
export function usedMatterGlyphs(doc: DesignFile): readonly string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("matter:") && matterIconSet.has(value)) found.add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value && typeof value === "object") {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(doc.pages);
  walk(doc.components);
  walk(doc.libraries);
  return matterIconNames.filter((name) => found.has(name));
}

/** Count of project marks, custom fonts, and used `matter:*` glyphs shown in Marks & Fonts. */
export function marksAndFontsCount(doc: DesignFile): number {
  return Object.keys(doc.assets ?? {}).length + usedMatterGlyphs(doc).length;
}

/** Semantic priority order for picking the primary variant prop to showcase on a specimen plate. */
const PRIMARY_VARIANT_PRIORITY = [
  "shape",
  "state",
  "variant",
  "kind",
  "type",
  "style",
  "size",
  "section",
] as const;

/** Turn a variant/option key (`blackHole`, `ai-models`, `plain`) into a clean display label. */
export function variantLabel(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
    .replace(/[-_]+/g, " ")
    .trim();
  if (!spaced) return value;
  return `${spaced[0]?.toUpperCase() ?? ""}${spaced.slice(1)}`;
}

/** Whether any layer inside a component's tree is a live motion canvas. */
export function hasMotionCanvas(node: Node): boolean {
  if (node.type === "canvas") return true;
  return (node.children ?? []).some(hasMotionCanvas);
}

/** The primary variant prop rendered on a component plate, prioritizing semantic axes over order. */
export function primaryVariantProp(component: Component): VariantProp | undefined {
  const entries = Object.entries(component.props ?? {}).filter(
    (entry): entry is [string, Extract<Prop, { readonly kind: "variant" }>] =>
      entry[1].kind === "variant" && entry[1].options.length > 0,
  );
  if (entries.length === 0) return undefined;
  for (const key of PRIMARY_VARIANT_PRIORITY) {
    const match = entries.find(([name]) => name.toLowerCase() === key);
    if (match) {
      return { name: match[0], options: match[1].options, default: match[1].default };
    }
  }
  const first = entries[0];
  return first
    ? { name: first[0], options: first[1].options, default: first[1].default }
    : undefined;
}

/** How tall one specimen of a component stands on the Shelf; rows are sorted short → medium → tall. */
export type HeightBand = "short" | "medium" | "tall";

/** Breathing room around one specimen: lean for hug-width atoms, roomier where a shadow or a fixed frame needs it. */
export function specimenPad(component: Component | undefined): number {
  const root = component?.root;
  if (!root) return 8;
  const hugWidth = root.w === "hug" || root.w === undefined;
  const shadowed = root.shadow !== undefined || root.dropShadow !== undefined;
  return hugWidth && root.h !== "fill" && !shadowed ? 4 : 8;
}

/** Default width for a fill-width specimen with no `maxW` of its own. */
const specimenFillWidth = 480;
const specimenFillCap = 640;
/** A fill-height specimen stands on a stage at least this tall (it grows with taller content). */
export const specimenFillHeight = 260;

const num = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/** Padding as `{ x, y }` from a number, `[v, h]` or `[t, r, b, l]` (tokens count as 8). */
function padXY(value: unknown): { readonly x: number; readonly y: number } {
  if (typeof value === "number") return { x: value, y: value };
  if (Array.isArray(value)) {
    const [a, b, c, d] = value.map((v) => num(v, 8));
    if (value.length === 2) return { x: b ?? 0, y: a ?? 0 };
    if (value.length === 4) return { x: ((b ?? 0) + (d ?? 0)) / 2, y: ((a ?? 0) + (c ?? 0)) / 2 };
  }
  return value === undefined ? { x: 0, y: 0 } : { x: 8, y: 8 };
}

/** Rough natural width of a hug-width layer: enough to decide side-by-side vs one at a time. */
function estimateNodeW(node: Node): number {
  if (typeof node.w === "number") return node.w;
  if (node.type === "text") {
    const text = typeof node.text === "string" ? node.text : "";
    return Math.ceil(text.length * num(node.size, 13) * 0.58);
  }
  if (node.type === "icon") return num(node.size, 16);
  const children = node.children ?? [];
  if (!children.length) return node.type === "instance" ? 96 : 0;
  const pad = padXY(node.pad);
  const gap = num(node.gap, 0);
  const widths = children.map(estimateNodeW);
  const inner =
    node.dir === "row"
      ? widths.reduce((sum, w) => sum + w, 0) + gap * (children.length - 1)
      : Math.max(...widths);
  return inner + pad.x * 2;
}

/** Rough natural height of a hug-height layer. */
function estimateNodeH(node: Node): number {
  if (typeof node.h === "number") return node.h;
  if (node.type === "text") return Math.ceil(num(node.size, 13) * 1.45);
  if (node.type === "icon") return num(node.size, 16);
  const children = node.children ?? [];
  if (!children.length) return node.type === "instance" ? 40 : 0;
  const pad = padXY(node.pad);
  const gap = num(node.gap, 0);
  const heights = children.map(estimateNodeH);
  const inner =
    node.dir === "row"
      ? Math.max(...heights)
      : heights.reduce((sum, h) => sum + h, 0) + gap * (children.length - 1);
  return inner + pad.y * 2;
}

/** One specimen's natural width on the Shelf, its padding included (design px). */
export function specimenNaturalWidth(component: Component): number {
  const root = component.root;
  const pad = specimenPad(component);
  if (typeof root.w === "number") return Math.max(48, root.w + pad * 2);
  if (root.w === "fill") {
    const maxW = typeof root.maxW === "number" ? root.maxW : specimenFillWidth;
    return Math.max(48, Math.min(maxW, specimenFillCap));
  }
  return Math.max(24, estimateNodeW(root) + pad * 2);
}

/** One specimen's natural height on the Shelf, its padding included (design px). */
export function specimenNaturalHeight(component: Component): number {
  const root = component.root;
  const pad = specimenPad(component);
  if (typeof root.h === "number") return root.h + pad * 2;
  if (root.h === "fill") return specimenFillHeight;
  return estimateNodeH(root) + pad * 2;
}

/** Short (chips, buttons, orbs), medium (fields, rows, cards) or tall (sidebars, sheets, modals). */
export function specimenHeightBand(component: Component): HeightBand {
  if (component.root.h === "fill") return "tall";
  const h = specimenNaturalHeight(component);
  if (h <= 80) return "short";
  if (h <= 180) return "medium";
  return "tall";
}

const bandOrder: Readonly<Record<HeightBand, number>> = { short: 0, medium: 1, tall: 2 };

/** Sort Shelf items short → medium → tall, then by name A–Z, so each row holds one clean height. */
export function compareSpecimens(a: Component, b: Component): number {
  return (
    bandOrder[specimenHeightBand(a)] - bandOrder[specimenHeightBand(b)] ||
    a.name.localeCompare(b.name)
  );
}

/** Widest strip of side-by-side variants a plate holds before it shows one at a time. */
export const specimenStripMax = 520;
/** Most variants shown side by side; more show one at a time with a switcher. */
export const specimenSideBySideMax = 6;
/** Gap between side-by-side variants, and the plate's own horizontal padding (CSS keeps these). */
export const specimenCellGap = 12;
export const specimenPlatePadX = 16;

export type SpecimenLayout = {
  readonly band: HeightBand;
  readonly variantCount: number;
  /** Every variant of the primary axis side by side at 1:1 (else the default alone, with a switcher). */
  readonly sideBySide: boolean;
  /** One specimen's natural width (design px). */
  readonly cellW: number;
  /** The card's natural width: the strip it shows plus the plate's padding (CSS `--card-w`). */
  readonly cardW: number;
};

/** How a component sits on the Shelf: its height band, whether its variants fit side by side, and its natural width. */
export function specimenLayout(component: Component): SpecimenLayout {
  const variantCount = primaryVariantProp(component)?.options.length ?? 0;
  const cellW = specimenNaturalWidth(component);
  const count = Math.max(1, variantCount);
  const strip = count * cellW + (count - 1) * specimenCellGap;
  const sideBySide = count === 1 || (count <= specimenSideBySideMax && strip <= specimenStripMax);
  const shown = sideBySide ? strip : cellW;
  return {
    band: specimenHeightBand(component),
    variantCount,
    sideBySide,
    cellW,
    cardW: Math.round(shown + specimenPlatePadX * 2),
  };
}

/** Secondary variant, toggle and number props: available to inspectors and Studio controls. */
export function secondaryInteractiveProps(component: Component): readonly InteractiveProp[] {
  const primary = primaryVariantProp(component)?.name;
  const out: InteractiveProp[] = [];
  for (const [name, prop] of Object.entries(component.props ?? {})) {
    if (name === primary) continue;
    if (prop.kind === "variant" && prop.options.length > 0) {
      out.push({ kind: "variant", name, options: prop.options, default: prop.default });
    } else if (prop.kind === "toggle") {
      out.push({ kind: "toggle", name, default: prop.default });
    } else if (prop.kind === "number") {
      out.push({
        kind: "number",
        name,
        min: prop.min,
        max: prop.max,
        ...(prop.step !== undefined && { step: prop.step }),
        default: prop.default,
      });
    }
  }
  return out;
}

/** Stand-in screen for drawing a single component specimen, carrying `hugW` for hug-width atoms. */
export type SpecimenScreen = Screen & { readonly hugW?: boolean };

/**
 * Build a true-size stand-in screen for drawing a single component specimen on the Shelf. A
 * fill-height specimen stands in a frame at least `specimenFillHeight` tall that grows with its
 * content, so a tall sidebar is never cropped.
 */
export function specimenScreen(
  doc: DesignFile,
  componentId: string,
  props?: Readonly<Record<string, PropValue>>,
  hostWidth?: number,
): SpecimenScreen {
  const view = withLibraries(doc);
  const component = view.components?.[componentId];
  const ownW = component?.root.w;
  const ownH = component?.root.h;
  const ownMaxW = typeof component?.root.maxW === "number" ? component.root.maxW : undefined;
  const pad = specimenPad(component);

  let w: number;
  let hugW = false;
  if (typeof ownW === "number") {
    w = Math.max(48, ownW + pad * 2);
  } else if (ownW === "fill") {
    w = Math.max(48, Math.min(ownMaxW ?? specimenFillCap, hostWidth ?? specimenFillCap));
  } else {
    w = 0;
    hugW = true;
  }

  const h: number | "hug" = typeof ownH === "number" ? ownH + pad * 2 : "hug";

  const cleanProps = props && Object.keys(props).length > 0 ? props : undefined;
  const instance: Node = {
    id: "specimen",
    type: "instance",
    of: componentId,
    ...(cleanProps && { props: cleanProps }),
  };
  // A row frame with a min height: the fill-height instance stretches to it, and the frame grows
  // past it when the content is taller (a hug-height screen never clips).
  const fillStage: Node = {
    id: "stage",
    type: "frame",
    dir: "row",
    w: ownW === "fill" ? "fill" : "hug",
    minH: specimenFillHeight - pad * 2,
    children: [instance],
  };
  const root: Node = {
    id: "root",
    type: "frame",
    pad,
    align: "center",
    justify: ownH === "fill" ? "start" : "center",
    scroll: false,
    children: [ownH === "fill" ? fillStage : instance],
  };
  return {
    id: `sheet-${componentId}`.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64),
    name: component?.name ?? componentId,
    w,
    h,
    x: 0,
    y: 0,
    insets: [0, 0],
    root,
    ...(hugW && { hugW: true }),
  };
}

/** Resolve which token mode name in `doc` best matches a requested preview appearance ("light" | "dark"). */
export function modeForAppearance(modes: readonly string[], appearance: "light" | "dark"): string {
  const exact = modes.find((m) => m.toLowerCase() === appearance);
  if (exact) return exact;
  const partial = modes.find((m) => m.toLowerCase().includes(appearance));
  if (partial) return partial;
  if (appearance === "dark" && modes.length > 1) return modes[modes.length - 1] ?? "dark";
  return modes[0] ?? appearance;
}

/**
 * Design-derived CSS custom properties for a Light or Dark specimen stage, pulling from the
 * file's effective tokens with clean Light/Dark design paint fallbacks (zero UI literals).
 */
export function stageVars(
  doc: DesignFile,
  surface: "light" | "dark",
): Readonly<Record<"--sheet-ground" | "--sheet-ink" | "--sheet-accent", string>> {
  const modes = doc.tokens.modes;
  const hasMatchingMode = modes.some((m) => m.toLowerCase().includes(surface));
  const tokens = effectiveTokens(doc);
  const mode = modeForAppearance(modes, surface);
  const resolve = makeResolver(tokens, mode);
  const pick = (names: readonly string[]): string | undefined => {
    for (const name of names) {
      const value = resolve.value(`{${name}}`);
      if (typeof value === "string" && isColorLiteral(value)) return value;
    }
    return undefined;
  };
  const fallbackGround = surface === "dark" ? keyboardPaint.dark.ground : starterPaint.ground;
  const fallbackInk = surface === "dark" ? keyboardPaint.dark.ink : keyboardPaint.light.ink;
  const ground = hasMatchingMode
    ? (pick(["color.window", "color.ground", "color.sunken", "color.surface"]) ?? fallbackGround)
    : fallbackGround;
  const ink = hasMatchingMode
    ? (pick(["color.text-secondary", "color.text", "color.ink"]) ?? fallbackInk)
    : fallbackInk;
  const accent = pick(["color.accent", "color.primary"]) ?? starterPaint.accent;
  return {
    "--sheet-ground": ground,
    "--sheet-ink": ink,
    "--sheet-accent": accent,
  };
}

/** Derive a clean lowercase kit ID (matching `kitIdPattern`) from a file title, avoiding collisions. */
export function deriveKitId(
  title: string,
  existing: Readonly<Record<string, unknown>> = {},
): string {
  let stem = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!stem || !/^[a-z]/.test(stem)) stem = `kit${stem ? `-${stem}` : ""}`;
  stem = stem.slice(0, 28).replace(/-+$/, "") || "kit";
  if (!Object.hasOwn(existing, stem) && kitIdPattern.test(stem)) return stem;
  for (let n = 2; n < 100; n++) {
    const next = `${stem.slice(0, 28)}-${n}`;
    if (!Object.hasOwn(existing, next) && kitIdPattern.test(next)) return next;
  }
  return stem;
}

/** Validate a kit ID against the model's `kitIdPattern`. */
export function kitIdProblem(id: string): string | undefined {
  const trimmed = id.trim();
  if (!trimmed) return "Give the library a short lowercase ID, like matter.";
  if (!kitIdPattern.test(trimmed))
    return "Start with a letter and use lowercase letters, digits or - (up to 32 characters).";
  return undefined;
}

/** A candidate file for Link Library, tagged with its existing kit ID when already linked. */
export type LibraryCandidate = FileSummary & { readonly linkedKit?: string };

/** The kit ID already linking `candidateFileId`, if any. */
export function linkedKitForFile(
  libraries: DesignFile["libraries"],
  candidateFileId: string,
): string | undefined {
  for (const [kit, lib] of Object.entries(libraries ?? {})) {
    if (lib.file === candidateFileId) return kit;
  }
  return undefined;
}

/** Rank candidate files for Link Library: components > 0 first, unlinked ahead of already-linked; hide 0-component scratch files unless searching. */
export function rankLibraryCandidates(
  files: readonly FileSummary[],
  currentFileId: string | undefined,
  query = "",
  libraries?: DesignFile["libraries"],
): {
  readonly visible: readonly LibraryCandidate[];
  readonly hiddenCount: number;
} {
  const needle = query.trim().toLowerCase();
  const eligible: LibraryCandidate[] = files
    .filter((file) => file.id !== currentFileId && !file.archived)
    .map((file) => {
      const linkedKit = linkedKitForFile(libraries, file.id);
      return linkedKit ? { ...file, linkedKit } : file;
    });
  const sorted = [...eligible].sort((a, b) => {
    const hasCompA = a.components > 0 ? 1 : 0;
    const hasCompB = b.components > 0 ? 1 : 0;
    if (hasCompA !== hasCompB) return hasCompB - hasCompA;
    const linkedA = a.linkedKit ? 1 : 0;
    const linkedB = b.linkedKit ? 1 : 0;
    if (linkedA !== linkedB) return linkedA - linkedB;
    if (a.components !== b.components) return b.components - a.components;
    if (a.tokens !== b.tokens) return b.tokens - a.tokens;
    return b.updated - a.updated || a.title.localeCompare(b.title);
  });
  if (needle) {
    const matched = sorted.filter((file) => file.title.toLowerCase().includes(needle));
    return { visible: matched, hiddenCount: 0 };
  }
  const withComponents = sorted.filter((file) => file.components > 0);
  const hiddenCount = sorted.length - withComponents.length;
  return { visible: withComponents, hiddenCount };
}

/** Short human label for a linked library (its title, or kit ID as fallback). */
export function libraryLabel(doc: Pick<DesignFile, "libraries">, kit: string): string {
  return doc.libraries?.[kit]?.title ?? kit;
}

/** Build `PartWire[]` for Compare when reviewing a library update (changed library components, tokens & motions). */
export function buildLibraryUpdateParts(
  current: DesignFile,
  updated: DesignFile,
  kit: string,
  changedScreens: readonly string[],
): readonly PartWire[] {
  const parts: PartWire[] = [];
  for (const id of changedScreens) {
    const name = screenById(updated, id)?.name ?? screenById(current, id)?.name ?? id;
    parts.push({ id: `screen:${id}`, kind: "screen", name, change: "changed", needs: [] });
  }

  const beforeComps = effectiveComponents(current) ?? {};
  const afterComps = effectiveComponents(updated) ?? {};
  const compIds = new Set(
    [...Object.keys(beforeComps), ...Object.keys(afterComps)].filter(
      (id) => splitLibraryId(id)?.kit === kit,
    ),
  );
  for (const id of [...compIds].sort()) {
    const before = beforeComps[id];
    const after = afterComps[id];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const change: PartWire["change"] = !before ? "added" : !after ? "removed" : "changed";
    parts.push({
      id: `component:${id}`,
      kind: "component",
      name: after?.name ?? before?.name ?? id,
      change,
      needs: [],
    });
  }

  const beforeTokens = effectiveTokens(current);
  const afterTokens = effectiveTokens(updated);
  const beforeLibTokens = current.libraries?.[kit]?.tokens ?? {};
  const afterLibTokens = updated.libraries?.[kit]?.tokens ?? {};
  const tokenNames = new Set([...Object.keys(beforeLibTokens), ...Object.keys(afterLibTokens)]);
  const modes = [...new Set([...beforeTokens.modes, ...afterTokens.modes])];
  for (const name of [...tokenNames].sort()) {
    const had = Object.hasOwn(beforeLibTokens, name);
    const has = Object.hasOwn(afterLibTokens, name);
    const differs =
      had !== has ||
      modes.some(
        (mode) =>
          JSON.stringify(resolveToken(beforeTokens, name, mode)) !==
          JSON.stringify(resolveToken(afterTokens, name, mode)),
      );
    if (!differs) continue;
    const change: PartWire["change"] = !had ? "added" : !has ? "removed" : "changed";
    parts.push({
      id: `token:${name}`,
      kind: "token",
      name,
      change,
      needs: [],
    });
  }

  // Motions sit under Other, named as Compare names a proposal's (src/model/partial.ts).
  const beforeMotions = current.libraries?.[kit]?.motions ?? {};
  const afterMotions = updated.libraries?.[kit]?.motions ?? {};
  const motionIds = new Set([...Object.keys(beforeMotions), ...Object.keys(afterMotions)]);
  for (const id of [...motionIds].sort()) {
    const before = beforeMotions[id];
    const after = afterMotions[id];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const change: PartWire["change"] = !before ? "added" : !after ? "removed" : "changed";
    parts.push({
      id: `motion:${libraryComponentId(kit, id)}`,
      kind: "other",
      name: `Motion: ${after?.name ?? before?.name ?? id}`,
      change,
      needs: [],
    });
  }
  return parts;
}

/** Collect every layer in a component's tree with its nesting depth for the Component Inspector layer list. */
export function componentLayerList(
  root: Node,
  depth = 0,
): readonly { readonly node: Node; readonly depth: number }[] {
  const out: { readonly node: Node; readonly depth: number }[] = [{ node: root, depth }];
  for (const child of root.children ?? []) {
    out.push(...componentLayerList(child, depth + 1));
  }
  return out;
}

/** Readable summary of a component prop for read-only display. */
export function propSummary(prop: Prop): string {
  switch (prop.kind) {
    case "variant":
      return `${prop.options.join(" · ")} (default: ${prop.default})`;
    case "toggle":
      return `Toggle (default: ${prop.default ? "on" : "off"})`;
    case "number":
      return `${prop.min}–${prop.max} (default: ${prop.default})`;
    case "text":
      return `Text (“${prop.default}”)`;
    case "icon":
      return `Icon (${prop.default})`;
    case "slot":
      return "Slot";
  }
}
