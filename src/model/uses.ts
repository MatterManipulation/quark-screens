// The reference index: which layers use a token, a component, a picture or some words,
// across screens, their states and the components themselves. A state counts only where
// it differs from Default, so one headline shared by twelve states is one use.
import { assetNames } from "./asset-names.js";
import { effectiveComponents } from "./library-view.js";
import { pictureIds } from "./picture-modes.js";
import { applyDelta, findNode, stateTree } from "./states.js";
import { tokenPath } from "./tokens.js";
import type { Component, DesignFile, Node } from "./types.js";

export type FindKind = "token" | "component" | "picture" | "text";
export type Query = { readonly kind: FindKind; readonly key: string };
/** One query, or every picture in one walk. */
type Search = Query | { readonly kind: "picture"; readonly key?: undefined };

export type Use = {
  readonly screen?: string;
  readonly state?: string;
  readonly component?: string;
  readonly variant?: string;
  readonly layer: string;
  /** Where in the layer: "fill", "text", "at.desk.pad", "over.label.color", "props.title". */
  readonly field: string;
  readonly text?: string;
  /** Which picture, when the search was for every picture. */
  readonly picture?: string;
};

/** Fields whose words a text search reads and a replace may change. */
export const wordFields: ReadonlySet<string> = new Set(["text", "placeholder", "label"]);

/** What a search string means: `{token}`, a component or picture ID, else words. */
export function classify(file: DesignFile, query: string): Query {
  const token = tokenPath(query.trim());
  if (token) return { kind: "token", key: token };
  const components = effectiveComponents(file);
  if (components && Object.hasOwn(components, query)) return { kind: "component", key: query };
  if (file.assets && Object.hasOwn(file.assets, query)) return { kind: "picture", key: query };
  // A picture's chosen ID stands for its stored one, as it does in `edit`.
  const stored = assetNames(file, []).get(query);
  if (stored !== undefined) return { kind: "picture", key: stored };
  return { kind: "text", key: query };
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Text props of an instance's component: the props whose values are words. */
function textProps(file: DesignFile, node: Node): ReadonlySet<string> {
  const component =
    node.type === "instance" ? effectiveComponents(file)?.[String(node.of)] : undefined;
  return new Set(
    Object.entries(component?.props ?? {})
      .filter(([, prop]) => prop.kind === "text")
      .map(([name]) => name),
  );
}

type Hit = { readonly field: string; readonly value: string };

/** Each place a layer's own fields match: its fields, its width changes and its overrides. */
export function layerHits(file: DesignFile, node: Node, query: Search): readonly Hit[] {
  const hits: Hit[] = [];
  const needle = query.key?.toLowerCase() ?? "";
  const scan = (fields: Record<string, unknown>, path: string) => {
    for (const [key, value] of Object.entries(fields)) {
      if (key === "id" || key === "type" || key === "children") continue;
      const field = `${path}${key}`;
      if ((key === "at" || key === "over") && record(value)) {
        for (const [name, inner] of Object.entries(value))
          if (record(inner)) scan(inner, `${field}.${name}.`);
        continue;
      }
      if (key === "props" && record(value)) {
        if (query.kind !== "text") continue;
        const props = textProps(file, node);
        for (const [name, prop] of Object.entries(value))
          if (typeof prop === "string" && props.has(name) && prop.toLowerCase().includes(needle))
            hits.push({ field: `props.${name}`, value: prop });
        continue;
      }
      if (query.kind === "text") {
        if (
          wordFields.has(key) &&
          typeof value === "string" &&
          value.toLowerCase().includes(needle)
        )
          hits.push({ field, value });
      } else if (query.kind === "token") {
        const text =
          typeof value === "string"
            ? value
            : Array.isArray(value)
              ? value
                  .map((item) => (typeof item === "object" ? JSON.stringify(item) : item))
                  .join(" ")
              : "";
        if (text.includes(`{${query.key}}`)) hits.push({ field, value: text });
      } else if (query.kind === "picture") {
        if (key === "src")
          for (const id of pictureIds(value))
            if (query.key === undefined || query.key === id) hits.push({ field, value: id });
      } else if (key === "of" && value === query.key && node.type === "instance")
        hits.push({ field, value: query.key });
    }
  };
  scan(node as Record<string, unknown>, "");
  return hits;
}

type Place = Omit<Use, "layer" | "field" | "text">;

/** Uses in `tree`; with `base`, only where the layer's matched field differs from it there. */
function treeUses(
  file: DesignFile,
  tree: Node,
  query: Search,
  place: Place,
  into: Use[],
  base?: Node,
) {
  const visit = (node: Node) => {
    const hits = layerHits(file, node, query);
    const before = base && hits.length ? findNode(base, node.id) : undefined;
    const old = before ? layerHits(file, before, query) : [];
    for (const hit of hits) {
      if (old.some(({ field, value }) => field === hit.field && value === hit.value)) continue;
      into.push({
        ...place,
        layer: node.id,
        field: hit.field,
        ...(query.kind === "text" && { text: hit.value.slice(0, 80) }),
        ...(query.key === undefined && { picture: hit.value }),
      });
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
}

function componentUses(
  file: DesignFile,
  id: string,
  component: Component,
  query: Search,
  into: Use[],
) {
  treeUses(file, component.root, query, { component: id }, into);
  for (const [name, prop] of Object.entries(component.props ?? {})) {
    if (
      prop.kind === "text" &&
      query.kind === "text" &&
      prop.default.toLowerCase().includes(query.key.toLowerCase())
    )
      into.push({
        component: id,
        layer: prop.layer,
        field: `props.${name}`,
        text: prop.default.slice(0, 80),
      });
    if (prop.kind !== "variant") continue;
    for (const [option, delta] of Object.entries(prop.deltas ?? {}))
      treeUses(
        file,
        applyDelta(component.root, delta),
        query,
        { component: id, variant: option },
        into,
        component.root,
      );
  }
}

export type Scope = { readonly page?: string; readonly screen?: string };

/** Every use of `query` in scope; the whole file also searches its components. */
export function findUses(file: DesignFile, query: Search, scope: Scope = {}): readonly Use[] {
  const uses: Use[] = [];
  const pages = file.pages.filter((page) => scope.page === undefined || page.id === scope.page);
  const screens = pages
    .flatMap((page) => page.screens)
    .filter((screen) => scope.screen === undefined || screen.id === scope.screen);
  for (const screen of screens) {
    treeUses(file, screen.root, query, { screen: screen.id }, uses);
    for (const state of screen.states ?? [])
      treeUses(
        file,
        stateTree(screen, state.id),
        query,
        { screen: screen.id, state: state.id },
        uses,
        screen.root,
      );
  }
  if (scope.page === undefined && scope.screen === undefined)
    for (const [id, component] of Object.entries(file.components ?? {}))
      componentUses(file, id, component, query, uses);
  return uses;
}

/** How many uses `findUses` finds of each of the file's pictures, counted in one walk. */
export function pictureUses(file: DesignFile): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  if (Object.values(file.assets ?? {}).every((asset) => asset.type === "font/woff2")) return counts;
  for (const { picture = "" } of findUses(file, { kind: "picture" }))
    counts.set(picture, (counts.get(picture) ?? 0) + 1);
  return counts;
}

/** The components a screen or a state places, the file's own, and every one those place. */
export function placedComponents(file: DesignFile): ReadonlySet<string> {
  const placed = new Set<string>(Object.keys(file.components ?? {}));
  const components = effectiveComponents(file) ?? {};
  const waiting = [...placed];
  const visit = (node: Node) => {
    if (node.type === "instance" && typeof node.of === "string" && !placed.has(node.of)) {
      placed.add(node.of);
      waiting.push(node.of);
    }
    for (const child of node.children ?? []) visit(child);
  };
  for (const screen of file.pages.flatMap((page) => page.screens)) {
    visit(screen.root);
    for (const state of screen.states ?? []) visit(stateTree(screen, state.id));
  }
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    const component = Object.hasOwn(components, id) ? components[id] : undefined;
    if (!component) continue;
    visit(component.root);
    for (const prop of Object.values(component.props ?? {}))
      if (prop.kind === "variant")
        for (const delta of Object.values(prop.deltas ?? {}))
          visit(applyDelta(component.root, delta));
  }
  return placed;
}
