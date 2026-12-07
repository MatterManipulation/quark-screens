// Renaming a token renames every use of it in one step: layers in Default and in each
// state's changes, components (their roots, variant changes and instances' overrides),
// and other tokens that point at it, whole or inside a type style, shadow or gradient.
// A `{token}` in any field is a reference (drawing resolves it, validation checks it),
// so every field is rewritten but a layer's id, type and component. Links hold none.

import { fail } from "./edit.js";
import { tokenProvenance } from "./library-view.js";
import type {
  Component,
  DesignFile,
  Node,
  NodeDelta,
  Screen,
  Token,
  TokenValue,
  Typography,
} from "./types.js";
import { tokenNamePattern } from "./validate.js";

export type RenameTokenOp = {
  readonly op: "rename_token";
  readonly from: string;
  readonly to: string;
};

type Touch = (screen: string, state?: string) => void;
type Swap = (value: unknown) => unknown;

/** A text or list with every `{from}` written as `{to}`; the same value when it has none. */
function swapper(from: string, to: string): Swap {
  const ref = `{${from}}`;
  const swap: Swap = (value) => {
    if (typeof value === "string")
      return value.includes(ref) ? value.split(ref).join(`{${to}}`) : value;
    if (!Array.isArray(value)) return value;
    // A list's objects (a text layer's runs) name tokens in their own fields.
    const next = value.map((item) =>
      typeof item === "object" && item !== null && !Array.isArray(item)
        ? swapFields(item as Readonly<Record<string, unknown>>, swap)
        : swap(item),
    );
    return next.some((item, at) => item !== value[at]) ? next : value;
  };
  return swap;
}

/** What names a layer rather than draws it. */
const kept = new Set(["id", "type", "of", "children"]);

/** A layer's fields (or a state's changes), rewritten, with an instance's props and
 * overrides. The same object when nothing changed. */
function swapFields<T extends Readonly<Record<string, unknown>>>(record: T, swap: Swap): T {
  let next: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(record)) {
    let swapped: unknown = value;
    if (kept.has(key)) continue;
    if ((key === "over" || key === "at") && typeof value === "object" && value !== null)
      swapped = swapOver(value, swap);
    else if (key === "props" && typeof value === "object" && value !== null)
      swapped = swapFields(value as Readonly<Record<string, unknown>>, swap);
    else swapped = swap(value);
    if (swapped !== value) {
      next ??= { ...record };
      next[key] = swapped;
    }
  }
  return (next as T | undefined) ?? record;
}

/** An instance's overrides: each inner layer's own fields. */
function swapOver(over: object, swap: Swap): unknown {
  let changed = false;
  const next = Object.fromEntries(
    Object.entries(over).map(([layer, fieldsOf]) => {
      const swapped =
        typeof fieldsOf === "object" && fieldsOf !== null ? swapFields(fieldsOf, swap) : fieldsOf;
      if (swapped !== fieldsOf) changed = true;
      return [layer, swapped];
    }),
  );
  return changed ? next : over;
}

function swapNode(node: Node, swap: Swap): Node {
  const own = swapFields(node, swap);
  const children = node.children?.map((child) => swapNode(child, swap));
  const childrenChanged = children?.some((child, at) => child !== node.children?.[at]) ?? false;
  if (own === node && !childrenChanged) return node;
  return { ...own, ...(childrenChanged && { children }) } as Node;
}

function swapDelta(delta: NodeDelta, swap: Swap): NodeDelta {
  const replace = delta.replace && swapNode(delta.replace, swap);
  const set = delta.set && swapFields(delta.set, swap);
  const add = delta.add?.map((node) => swapNode(node, swap));
  const edit = delta.edit?.map((item) => {
    const inner = swapDelta(item.delta, swap);
    return inner === item.delta ? item : { ...item, delta: inner };
  });
  const changed =
    replace !== delta.replace ||
    set !== delta.set ||
    (add?.some((node, at) => node !== delta.add?.[at]) ?? false) ||
    (edit?.some((item, at) => item !== delta.edit?.[at]) ?? false);
  if (!changed) return delta;
  return {
    ...delta,
    ...(replace && { replace }),
    ...(set && { set }),
    ...(add && { add }),
    ...(edit && { edit }),
  };
}

function swapScreen(screen: Screen, swap: Swap, touch: Touch): Screen {
  const root = swapNode(screen.root, swap);
  if (root !== screen.root) touch(screen.id);
  const states = screen.states?.map((state) => {
    const delta = swapDelta(state.delta, swap);
    if (delta === state.delta) return state;
    touch(screen.id, state.id);
    return { ...state, delta };
  });
  const statesChanged = states?.some((state, at) => state !== screen.states?.[at]) ?? false;
  if (root === screen.root && !statesChanged) return screen;
  return { ...screen, root, ...(statesChanged && { states }) };
}

function swapComponent(component: Component, swap: Swap): Component {
  const root = swapNode(component.root, swap);
  const props = component.props
    ? Object.fromEntries(
        Object.entries(component.props).map(([name, prop]) => {
          if (prop.kind !== "variant" || !prop.deltas) return [name, prop];
          const deltas = Object.fromEntries(
            Object.entries(prop.deltas).map(([option, delta]) => [option, swapDelta(delta, swap)]),
          );
          return [name, { ...prop, deltas }];
        }),
      )
    : undefined;
  return { ...component, root, ...(props && { props }) };
}

function swapValue(value: TokenValue, swap: Swap): TokenValue {
  if (typeof value !== "object") return swap(value) as TokenValue;
  return Object.fromEntries(
    Object.entries(value).map(([part, item]) => [part, swap(item)]),
  ) as Typography;
}

function swapToken(token: Token, swap: Swap): Token {
  return {
    ...token,
    ...(token.value !== undefined && { value: swapValue(token.value, swap) }),
    ...(token.modes && {
      modes: Object.fromEntries(
        Object.entries(token.modes).map(([mode, value]) => [mode, swapValue(value, swap)]),
      ),
    }),
  };
}

export function renameToken(file: DesignFile, op: RenameTokenOp, touch: Touch): DesignFile {
  const { from, to } = op;
  const linked = tokenProvenance(file, from);
  if (linked?.kind === "library")
    fail(
      "rename_token",
      `from: {${from}} comes from linked library ${linked.kit}; set a token of that name to override it here.`,
    );
  if (!Object.hasOwn(file.tokens.set, from))
    fail("rename_token", `from: token {${from}} isn't in the file. Read tokens for names.`);
  if (!tokenNamePattern.test(to) || to.length > 120)
    fail("rename_token", "to: name tokens with dotted lowercase words, like color.text.");
  const taken = tokenProvenance(file, to);
  if (taken?.kind === "library")
    fail(
      "rename_token",
      `to: {${to}} is already a token of linked library ${taken.kit}; pick a new name.`,
    );
  if (taken) fail("rename_token", `to: {${to}} is already a token; pick a new name.`);
  const swap = swapper(from, to);
  // Same order, the token in its own place under its new name.
  const set = Object.fromEntries(
    Object.entries(file.tokens.set).map(([name, token]) => [
      name === from ? to : name,
      swapToken(token, swap),
    ]),
  );
  const components = file.components
    ? Object.fromEntries(
        Object.entries(file.components).map(([id, component]) => [
          id,
          swapComponent(component, swap),
        ]),
      )
    : undefined;
  const motions = file.motions
    ? Object.fromEntries(
        Object.entries(file.motions).map(([id, motion]) => [
          id,
          motion.tokens?.includes(from)
            ? { ...motion, tokens: motion.tokens.map((t) => (t === from ? to : t)) }
            : motion,
        ]),
      )
    : undefined;
  return {
    ...file,
    tokens: { ...file.tokens, set },
    pages: file.pages.map((page) => ({
      ...page,
      screens: page.screens.map((screen) => swapScreen(screen, swap, touch)),
    })),
    ...(components && { components }),
    ...(motions && { motions }),
  };
}
