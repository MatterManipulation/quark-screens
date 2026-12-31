import { assetNames, putAsset, withAssetIds } from "./asset-names.js";
import { type MadeIds, namedByWords, withIds } from "./auto-ids.js";
import { applyBrief } from "./brief.js";
import {
  applyComponentOp,
  type ComponentOp,
  dropStrandedLinks,
  insideHint,
  setInner,
} from "./component-ops.js";
import { applyComponentSet } from "./component-set.js";
import { drawnTree, expandTree, ownerOf } from "./components.js";
import { unshownValues } from "./control-values.js";
import { opProblem } from "./decode.js";
import { duplicateSteps } from "./duplicate.js";
import { insertAt, namedLinks, touchIn } from "./edit-parts.js";
import { applyRemoveScreenOp, applyScreenOp } from "./edit-screen.js";
import { fieldAllowed, isFieldName, type NodeType } from "./fields.js";
import { applyFixtureOp, applyPicks } from "./fixture-ops.js";
import { applyJourneyOp } from "./journey-ops.js";
import { applyLibraryOp, type LinkSource } from "./libraries.js";
import { effectiveComponents } from "./library-view.js";
import { applyMotionOp } from "./motions.js";
import { countedIn } from "./node-check.js";
import type { Op } from "./op-types.js";
import { lockInTests } from "./passed.js";
import { applyReplace } from "./replace.js";
import { keepRuns } from "./runs.js";
import { countNodes, diffNode, findNode, pruneDelta, stateTree, updateNode } from "./states.js";
import { renameToken } from "./token-rename.js";
import type {
  DesignFile,
  Destination,
  FieldValue,
  Link,
  Node,
  Page,
  Screen,
  ScreenState,
} from "./types.js";
import { dropUnder } from "./under.js";
import { checkField, checkFile, idPattern, normalizeNode, type Problem } from "./validate.js";
import { applyBreakpoints, atFields } from "./width-ops.js";

export type { Op };

export type EditResult =
  | {
      readonly ok: true;
      readonly file: DesignFile;
      readonly touched: readonly { readonly screen: string; readonly state?: string }[];
      readonly notes: readonly string[];
    }
  | { readonly ok: false; readonly step: number; readonly problems: readonly Problem[] };

class StepError extends Error {
  constructor(
    readonly at: string,
    message: string,
  ) {
    super(message);
  }
}

export const fail = (at: string, message: string): never => {
  throw new StepError(at, message);
};

/** A link's end without `state: "default"`, which other ops take for no state. */
function plain<T>(end: T): T {
  if (typeof end !== "object" || end === null || !("state" in end) || end.state !== "default")
    return end;
  const { state: _state, ...rest } = end;
  return rest as T;
}

/** The ops that carry layers: a screen's root, a layer, a component's root and its deltas. */
const layerOps: ReadonlySet<string> = new Set(["screen", "layer", "component"]);

/**
 * Refuses an op that carries a trimmed read's count for a layer's children anywhere in what
 * it sent, before any tree walks it. One rule for every op that carries layers; a set takes
 * no children at all and says so itself, and data rows, whose fields may be named anything,
 * are left alone.
 */
function refuseCounts(op: Op): void {
  const kind: string = op.op;
  if (!layerOps.has(kind)) return;
  const sent = op as unknown as Readonly<Record<string, unknown>>;
  const home = kind === "component" ? "components" : "screens";
  const owner = kind === "screen" || kind === "component" ? sent.id : sent.screen;
  const where = typeof owner === "string" ? `${home}/${owner}` : home;
  for (const [key, value] of Object.entries(sent)) {
    if (key === "op") continue;
    const counted = countedIn(value, where);
    if (counted) fail(counted.at, counted.message);
  }
}

export function allScreens(file: Pick<DesignFile, "pages">): readonly Screen[] {
  return file.pages.flatMap((page) => page.screens);
}

export function screenById(file: Pick<DesignFile, "pages">, id: string): Screen | undefined {
  for (const page of file.pages)
    for (const screen of page.screens) if (screen.id === id) return screen;
}

export function pageOf(file: DesignFile, screen: string): Page | undefined {
  return file.pages.find((page) => page.screens.some((item) => item.id === screen));
}

export function replaceScreen(
  file: DesignFile,
  id: string,
  change: (screen: Screen) => Screen,
): DesignFile {
  return {
    ...file,
    pages: file.pages.map((page) =>
      page.screens.some((screen) => screen.id === id)
        ? {
            ...page,
            screens: page.screens.map((screen) => (screen.id === id ? change(screen) : screen)),
          }
        : page,
    ),
  };
}

function collect(node: Node, into: Set<string>) {
  into.add(node.id);
  for (const child of node.children ?? []) collect(child, into);
}

function stateIds(screen: Screen): Set<string> {
  const ids = new Set<string>();
  collect(screen.root, ids);
  for (const state of screen.states ?? []) collect(stateTree(screen, state.id), ids);
  return ids;
}

/** Edit Default or one state's tree; a state stores only its difference. */
function editTree(screen: Screen, state: string | undefined, change: (tree: Node) => Node): Screen {
  if (state === undefined || state === "default") {
    const root = change(screen.root);
    if (root === screen.root) return screen;
    const states = screen.states?.map((item) => ({
      ...item,
      delta: pruneDelta(root, item.delta),
    }));
    return { ...screen, root, ...(states && { states }) };
  }
  const found = screen.states?.find((item) => item.id === state);
  if (!found)
    fail(
      `screens/${screen.id}`,
      `state: ${state} isn't a state of ${screen.name}. Add it with op "state".`,
    );
  const before = stateTree(screen, state);
  const after = change(before);
  if (after === before) return screen;
  const delta = diffNode(screen.root, after);
  return {
    ...screen,
    states: screen.states?.map((item) => (item.id === state ? { ...item, delta } : item)),
  };
}

function linkKey(link: Pick<Link, "from" | "on" | "event" | "label">) {
  return JSON.stringify([
    link.from.screen,
    link.from.state ?? "",
    link.from.layer ?? "",
    link.on ?? "press",
    link.event ?? "",
    link.label ?? "",
  ]);
}

/** Why `parent` can't take a layer: a frame does, and an instance whose component has a slot
 * (its children fill the slot, as when it is written whole). */
function parentRefusal(file: DesignFile, parent: Node): string | undefined {
  if (parent.type === "frame") return undefined;
  if (parent.type !== "instance")
    return `parent: ${parent.id} is a ${parent.type}; only a frame or an instance with a slot holds layers.`;
  const component = effectiveComponents(file)?.[String(parent.of)];
  return Object.values(component?.props ?? {}).some((prop) => prop.kind === "slot")
    ? undefined
    : `parent: ${parent.id} is an instance of a component with no slot; add to a frame.`;
}

function applyOp(
  file: DesignFile,
  op: Op,
  touched: Map<string, Set<string>>,
  notes: string[],
  made: MadeIds,
  who: { readonly by: "person" | "agent"; readonly now: number },
): DesignFile {
  const touch = touchIn(touched);
  const needScreen = (id: string): Screen =>
    screenById(file, id) ??
    fail(`screens/${id}`, `screen: ${id} isn't in the file. Read outline for screen IDs.`);

  refuseCounts(op);
  switch (op.op) {
    case "screen":
      return applyScreenOp(file, op, { needScreen, touch, notes, made, stateOnlyIds });
    case "remove_screen":
      return applyRemoveScreenOp(file, op, { needScreen, notes });
    case "page": {
      if (!idPattern.test(op.id)) fail("page", "id: use letters, digits, - or _.");
      const existing = file.pages.find((page) => page.id === op.id);
      const page: Page = existing
        ? { ...existing, ...(op.name !== undefined && { name: op.name }) }
        : { id: op.id, name: op.name ?? op.id, screens: [] };
      const others = file.pages.filter((item) => item.id !== op.id);
      const index = op.at ?? (existing ? file.pages.indexOf(existing) : others.length);
      return { ...file, pages: insertAt(others, page, index) };
    }
    case "remove_page": {
      const page =
        file.pages.find((item) => item.id === op.id) ??
        fail("page", `page: ${op.id} isn't in the file.`);
      if (page.screens.length)
        fail(
          "page",
          `${page.name} still holds ${page.screens.length} screens; move or remove them first.`,
        );
      return { ...file, pages: file.pages.filter((item) => item.id !== op.id) };
    }
    case "layer": {
      const screen = needScreen(op.screen);
      // Clear of every layer in Default and in each state, so no state finds two.
      const node = withIds(op.node, stateIdsWithout(screen, op.node), {
        ids: made,
        screen: op.screen,
      }) as Node;
      touch(op.screen, op.state);
      return replaceScreen(file, op.screen, (current) =>
        editTree(current, op.state, (tree) => {
          if (findNode(tree, node.id)) {
            if (node.id === tree.id) return node;
            return updateNode(tree, node.id, () => node);
          }
          const parentId = op.parent ?? tree.id;
          const parent =
            findNode(tree, parentId) ??
            fail(`screens/${op.screen}`, `parent: ${parentId} isn't a layer here.`);
          const refused = parentRefusal(file, parent);
          if (refused) fail(`screens/${op.screen}/${parentId}`, refused);
          return updateNode(tree, parentId, (target) => ({
            ...target,
            children: insertAt(target.children ?? [], node, op.at),
          }));
        }),
      );
    }
    case "duplicate": {
      const screen = needScreen(op.screen);
      const steps = duplicateSteps(screen, op, fail);
      let next = file;
      for (const step of steps.ops) next = applyOp(next, step, touched, notes, made, who);
      notes.push(`Copied ${steps.pairs.map(([from, to]) => `${from} as ${to}`).join(", ")}.`);
      return next;
    }
    case "set": {
      // A set inside a component (no screen) is applyComponentSet's, before this.
      const screenId = op.screen ?? fail("set", "screen: name the screen, or component.");
      needScreen(screenId);
      if (!op.layers.length) fail("set", "layers: name at least one layer.");
      touch(screenId, op.state);
      return replaceScreen(file, screenId, (current) =>
        editTree(current, op.state, (tree) => {
          let next = tree;
          for (const id of op.layers) {
            const where = `screens/${op.screen}/${id}`;
            // At a breakpoint the change lands in the layer's `at`, merged with what it holds.
            const fieldsOf = (node: Node | undefined) =>
              op.at === undefined || !node
                ? op.fields
                : atFields(file, current, node, op.at, op.fields, where);
            if (ownerOf(id)) {
              const drawn = effectiveComponents(file);
              const inner = findNode(expandTree(next, drawn), id);
              next = setInner(next, id, fieldsOf(inner), drawn, where);
              continue;
            }
            const node =
              findNode(next, id) ??
              fail(
                `screens/${op.screen}`,
                `layers: ${id} isn't a layer here. Read the screen for layer IDs.`,
              );
            const fields = fieldsOf(node);
            next = updateNode(next, id, (target) => setFields(target, fields, where, notes));
          }
          return next;
        }),
      );
    }
    case "remove": {
      needScreen(op.screen);
      touch(op.screen, op.state);
      return replaceScreen(file, op.screen, (current) =>
        editTree(current, op.state, (tree) => {
          let next = tree;
          for (const id of op.layers) {
            if (id === tree.id)
              fail(
                `screens/${op.screen}`,
                "layers: the screen's root stays; remove its children instead.",
              );
            if (!findNode(next, id))
              fail(`screens/${op.screen}`, `layers: ${id} isn't a layer here.${insideHint(id)}`);
            next = updateNode(next, id, () => undefined);
          }
          return next;
        }),
      );
    }
    case "move": {
      needScreen(op.screen);
      touch(op.screen, op.state);
      return replaceScreen(file, op.screen, (current) =>
        editTree(current, op.state, (tree) => {
          const node =
            findNode(tree, op.layer) ??
            fail(`screens/${op.screen}`, `layer: ${op.layer} isn't here.${insideHint(op.layer)}`);
          if (op.layer === tree.id) fail(`screens/${op.screen}`, "layer: the root can't move.");
          const target =
            findNode(tree, op.parent) ??
            fail(`screens/${op.screen}`, `parent: ${op.parent} isn't here.`);
          const refused = parentRefusal(file, target);
          if (refused) fail(`screens/${op.screen}`, refused);
          if (findNode(node, op.parent))
            fail(`screens/${op.screen}`, "parent: a layer can't move inside itself.");
          // `at` is the layer's index in its new parent after the move.
          const removed = updateNode(tree, op.layer, () => undefined);
          return updateNode(removed, op.parent, (parent) => ({
            ...parent,
            children: insertAt(parent.children ?? [], node, op.at),
          }));
        }),
      );
    }
    case "state": {
      const screen = needScreen(op.screen);
      if (!idPattern.test(op.id) || op.id === "default")
        fail(
          `screens/${op.screen}`,
          "id: name the state with letters, digits, - or _ (not default).",
        );
      const existing = screen.states?.find((state) => state.id === op.id);
      const kept = Object.keys(existing?.delta ?? {}).length;
      if (existing && kept > 0)
        notes.push(
          `${existing.name} already existed: it keeps its ${kept} change${kept === 1 ? "" : "s"}; remove_state first to start it clean.`,
        );
      touch(op.screen, op.id);
      return replaceScreen(file, op.screen, (current) => {
        const states = current.states ?? [];
        if (existing)
          return {
            ...current,
            states: states.map((state) =>
              state.id === op.id
                ? {
                    ...state,
                    ...(op.name !== undefined && { name: op.name }),
                    ...(op.ends === true && { ends: true as const }),
                    ...(op.ends === false && { ends: undefined }),
                    ...(op.under !== undefined && { under: op.under ?? undefined }),
                    ...(op.keyboard !== undefined && { keyboard: op.keyboard || undefined }),
                  }
                : state,
            ),
          };
        const from =
          op.from === undefined ? undefined : states.find((state) => state.id === op.from);
        if (op.from !== undefined && op.from !== "default" && !from)
          fail(`screens/${op.screen}`, `from: ${op.from} isn't a state of ${screen.name}.`);
        const state: ScreenState = {
          id: op.id,
          name: op.name ?? op.id,
          delta: from?.delta ?? {},
          ...(op.ends === true && { ends: true as const }),
          ...((op.under === undefined ? from?.under : op.under) && {
            under: (op.under ?? from?.under) as Destination,
          }),
          ...(op.keyboard !== undefined && op.keyboard !== false && { keyboard: op.keyboard }),
        };
        return { ...current, states: [...states, state] };
      });
    }
    case "remove_state": {
      const screen = needScreen(op.screen);
      if (!screen.states?.some((state) => state.id === op.id))
        fail(`screens/${op.screen}`, `id: ${op.id} isn't a state of ${screen.name}.`);
      const links = file.links?.filter(
        (link) =>
          !(link.from.screen === op.screen && link.from.state === op.id) &&
          !(
            typeof link.to === "object" &&
            link.to?.screen === op.screen &&
            link.to.state === op.id
          ),
      );
      const dropped = (file.links?.length ?? 0) - (links?.length ?? 0);
      const named = screen.states?.find((state) => state.id === op.id)?.name ?? op.id;
      if (dropped)
        notes.push(`Removed ${dropped} link${dropped === 1 ? "" : "s"} to or from ${named}.`);
      const startHere = file.start?.screen === op.screen && file.start.state === op.id;
      if (startHere) notes.push(`Start is now ${screen.name}'s Default; it was ${named}.`);
      const kept = dropUnder(file, (under) => under.screen === op.screen && under.state === op.id);
      if (kept.cleared.length)
        notes.push(`${kept.cleared.join(", ")} no longer drawn over ${named}.`);
      return {
        ...replaceScreen(kept.file, op.screen, (current) => {
          const { refs: oldRefs, refNotes: oldNotes, ...rest } = current;
          // A state's pins and what was declared about them go with it.
          const ofOthers = <T>(pins: Record<string, T> | undefined) =>
            Object.fromEntries(
              Object.entries(pins ?? {}).filter(
                ([key]) => key !== op.id && !key.startsWith(`${op.id}/`),
              ),
            );
          const refs = ofOthers(oldRefs);
          const refNotes = ofOthers(oldNotes);
          const unpinned = Object.keys(oldRefs ?? {}).length - Object.keys(refs).length;
          if (unpinned)
            notes.push(
              `Unpinned ${unpinned} reference picture${unpinned === 1 ? "" : "s"} of ${named}.`,
            );
          return {
            ...rest,
            states: current.states?.filter((state) => state.id !== op.id),
            ...(Object.keys(refs).length > 0 && { refs }),
            ...(Object.keys(refNotes).length > 0 && { refNotes }),
          };
        }),
        ...(links && { links }),
        ...(startHere && { start: { screen: op.screen } }),
      };
    }
    case "link": {
      const { op: _op, ...sent } = op;
      const link = { ...sent, from: plain(sent.from), to: plain(sent.to) } as Link;
      const screen = needScreen(link.from.screen);
      if (link.from.layer !== undefined) {
        if (!findNode(drawnTree(file, screen, link.from.state), link.from.layer))
          fail(
            `screens/${screen.id}`,
            `from.layer: ${link.from.layer} isn't a layer of ${screen.name}${link.from.state ? ` in ${link.from.state}` : ""}.`,
          );
      }
      const key = linkKey(link);
      const links = (file.links ?? []).filter((item) => linkKey(item) !== key);
      return { ...file, links: [...links, link] };
    }
    case "unlink": {
      const before = file.links?.length ?? 0;
      const from = plain(op.from);
      const links = (file.links ?? []).filter(
        (item) =>
          !(
            item.from.screen === from.screen &&
            (item.from.state ?? "") === (from.state ?? "") &&
            (from.layer === undefined || item.from.layer === from.layer) &&
            (op.on === undefined || (item.on ?? "press") === op.on) &&
            (op.event === undefined || item.event === op.event) &&
            (op.label === undefined || item.label === op.label)
          ),
      );
      // Nothing to remove is not an error: a rerun batch may unlink what is already gone.
      if (links.length === before) {
        notes.push(
          `unlink: no link from ${op.from.screen}${op.from.layer ? `/${op.from.layer}` : ""} matched; nothing removed.`,
        );
        return file;
      }
      return { ...file, links };
    }
    case "tokens": {
      const set = { ...file.tokens.set };
      for (const [name, token] of Object.entries(op.set ?? {})) {
        if (token === null) delete set[name];
        else set[name] = token;
      }
      return { ...file, tokens: { modes: op.modes ?? file.tokens.modes, set } };
    }
    case "rename_token":
      return renameToken(file, op, touch);
    case "breakpoints":
      return applyBreakpoints(file, op, notes);
    case "replace":
      return applyReplace(file, op, touch, notes);
    case "start": {
      const screen = needScreen(op.screen);
      if (op.state !== undefined && !screen.states?.some((state) => state.id === op.state))
        fail("start", `state: ${op.state} isn't a state of ${screen.name}.`);
      const start: Destination = { screen: op.screen, ...(op.state && { state: op.state }) };
      return { ...file, start };
    }
    case "asset": {
      const { op: _op, id, ...asset } = op;
      return putAsset(file, id, asset, notes, fail);
    }
    case "brief": {
      const done = applyBrief(file, op, who.by, who.now);
      return "file" in done ? done.file : fail("brief", done.problem);
    }
    case "motion":
    case "remove_motion":
      return applyMotionOp(file, op, fail);
    default:
      return applyComponentOp(file, op as ComponentOp, touch, notes);
  }
}

/** Layers some state added that Default doesn't hold. */
function stateOnlyIds(screen: Screen): Set<string> {
  const inDefault = new Set<string>();
  collect(screen.root, inDefault);
  return new Set([...stateIds(screen)].filter((id) => !inDefault.has(id)));
}

function stateIdsWithout(screen: Screen, node: unknown): Set<string> {
  const ids = stateIds(screen);
  const own = (node as { id?: unknown })?.id;
  if (typeof own === "string") removeSubtree(screen.root, own, ids);
  return ids;
}

function removeSubtree(tree: Node, id: string, ids: Set<string>) {
  const found = findNode(tree, id);
  if (found) {
    const inner = new Set<string>();
    collect(found, inner);
    for (const item of inner) ids.delete(item);
  }
}

/** A layer with fields set (null takes one away); `notes` hears what changing its words merged. */
export function setFields(
  node: Node,
  fields: Readonly<Record<string, unknown>>,
  at: string,
  notes?: string[],
): Node {
  const normalized = normalizeNode({ id: node.id, type: node.type, ...fields }) as Record<
    string,
    unknown
  >;
  const next: Record<string, unknown> = { ...node };
  for (const [key, value] of Object.entries(normalized)) {
    if (key === "id" || key === "type") continue;
    if (key === "props" || key === "over") {
      if (node.type !== "instance") fail(at, `${key}: only an instance takes ${key}.`);
      // Named entries merge into the instance's own; null takes one (or all) away.
      const merged = Object.entries(
        value === null ? {} : { ...node[key], ...(value as object) },
      ).filter(([, item]) => item !== null);
      if (merged.length) next[key] = Object.fromEntries(merged);
      else delete next[key];
      continue;
    }
    if (!isFieldName(key)) fail(at, `${key} isn't a layer field. Read kit fields.`);
    if (!fieldAllowed(node.type as NodeType, key as never))
      fail(at, `${key} doesn't apply to a ${node.type}.`);
    if (value === null) {
      delete next[key];
      continue;
    }
    const problem = checkField(key as never, value, node.type as NodeType);
    if (problem) fail(at, `${key} ${problem}.`);
    next[key] = value as FieldValue;
  }
  const kept = keepRuns(node, next, normalized);
  if (kept.merged) notes?.push(kept.merged);
  return kept.fields as Node;
}

/** The screen whose Default tree an op may change, if any. */
function defaultTreeOf(op: Op): string | undefined {
  if (op.op === "screen") return op.id;
  if (op.op === "layer" || op.op === "remove")
    return op.state === undefined || op.state === "default" ? op.screen : undefined;
}

/** Links pressed from layers that left Default go too, in Default and every state. */
function dropLinksFromGone(
  before: DesignFile,
  after: DesignFile,
  screenId: string,
  notes: string[],
): DesignFile {
  const old = screenById(before, screenId);
  const now = screenById(after, screenId);
  if (!old || !now || old.root === now.root || !after.links?.length) return after;
  const kept = new Set<string>();
  collect(expandTree(now.root, effectiveComponents(after)), kept);
  const was = new Set<string>();
  collect(expandTree(old.root, effectiveComponents(before)), was);
  const gone = (link: Link) =>
    link.from.screen === screenId &&
    link.from.layer !== undefined &&
    was.has(link.from.layer) &&
    !kept.has(link.from.layer);
  const dropped = after.links.filter(gone);
  if (!dropped.length) return after;
  const layers = [...new Set(dropped.map((link) => link.from.layer))].join(", ");
  notes.push(
    `Removed ${dropped.length === 1 ? "the link" : "links"} from ${layers} on ${now.name}.`,
  );
  return { ...after, links: after.links.filter((link) => !gone(link)) };
}

/** Apply a batch to a copy. Nothing is kept unless every step and the final file are valid. */
export function applyOps(
  file: DesignFile,
  ops: readonly Op[],
  options: {
    readonly icon?: (name: string) => boolean;
    /** Who sends the batch, for the brief's decision lines (the window is the person). */
    readonly by?: "person" | "agent";
    readonly now?: number;
    /** Each `link_library` step's library, by its index in `ops`, as the tool layer read it. */
    readonly libraries?: ReadonlyMap<number, LinkSource>;
    /**
     * `false` skips checking the whole file: only for the board's live drag preview, which is
     * drawn and never kept. Every edit that is kept is checked.
     */
    readonly validate?: false;
  } = {},
): EditResult {
  lockInTests(file);
  const touched = new Map<string, Set<string>>();
  const notes: string[] = [];
  const who = { by: options.by ?? "person", now: options.now ?? Date.now() } as const;
  const made: MadeIds = new Map();
  let next = file;
  // A picture's chosen name stands for its stored ID, in this batch and later ones.
  const named = withAssetIds(ops, assetNames(file, ops)) as Op[];
  for (const [index, op] of named.entries()) {
    const shape = opProblem(op);
    if (shape) return { ok: false, step: index + 1, problems: [shape] };
    try {
      const before = next;
      next =
        applyLibraryOp(next, op, options.libraries?.get(index), notes, fail) ??
        applyComponentSet(next, op, notes, fail) ??
        applyFixtureOp(next, op, notes, touchIn(touched), fail) ??
        applyJourneyOp(next, op, fail) ??
        applyOp(next, op, touched, notes, made, who);
      next = applyPicks(next, op as Record<string, unknown>, fail);
      const screen = defaultTreeOf(op);
      if (screen) next = dropLinksFromGone(before, next, screen, notes);
      if (op.op === "component") next = dropStrandedLinks(before, next, notes);
    } catch (error) {
      if (error instanceof StepError)
        return {
          ok: false,
          step: index + 1,
          problems: [namedByWords({ at: error.at, message: error.message }, made)],
        };
      throw error;
    }
  }
  const touchedScopes = () =>
    [...touched].flatMap(([screen, states]) =>
      [...states].map((state) => ({ screen, ...(state !== "default" && { state }) })),
    );
  if (options.validate === false) return { ok: true, file: next, touched: touchedScopes(), notes };
  const checked = checkFile(next, options);
  const unshown = checked.ok && who.by === "agent" ? unshownValues(file, checked.value) : [];
  if (!checked.ok || unshown.length) {
    const problems = checked.ok ? unshown.slice(0, 12) : checked.problems;
    // A link's problem names the link and the step that wrote it, not its index.
    const linked = namedLinks(problems, next.links, ops);
    if (linked.step !== undefined)
      return { ok: false, step: linked.step, problems: linked.problems };
    // Blame the last step that touched the screen named in the first problem.
    const screen = /^(?:screens|components|motions)\/([^/]+)/.exec(problems[0]?.at ?? "")?.[1];
    let step = ops.length;
    if (screen)
      for (let index = ops.length - 1; index >= 0; index--) {
        const op = ops[index] as Record<string, unknown>;
        if (op.op === "link" || op.op === "unlink") continue;
        if (op.screen === screen || op.id === screen) {
          step = index + 1;
          break;
        }
      }
    return {
      ok: false,
      step,
      problems: linked.problems.map((problem) => namedByWords(problem, made)),
    };
  }
  for (const screen of allScreens(checked.value))
    if (countNodes(screen.root) > 2000)
      return {
        ok: false,
        step: ops.length,
        problems: [{ at: `screens/${screen.id}`, message: "A screen holds up to 2000 layers." }],
      };
  return {
    ok: true,
    file: checked.value,
    touched: touchedScopes(),
    notes,
  };
}
