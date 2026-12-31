// What makes a component or an instance invalid. The tree checks themselves (fields,
// tokens, IDs) are validate.ts's; this file adds what only components have.
import { expandChecked, innerId, usedComponents } from "./components.js";
import { unknownIconMessage } from "./icons.js";
import { findNode } from "./states.js";
import { type Components, limits, type Node, type Prop, propKinds } from "./types.js";

/** The tree checks validate.ts lends, so both files share one set of rules. */
export type TreeChecks = {
  readonly tree: (root: unknown, at: string) => boolean;
  readonly state: (root: Node, delta: unknown, at: string) => void;
  readonly report: (at: string, message: string) => void;
  readonly icon?: (name: string) => boolean;
  readonly motions?: Readonly<Record<string, unknown>>;
};

type ComponentCheck = (checks: TreeChecks, siblings: Readonly<Record<string, unknown>>) => void;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const componentId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const propName = /^[A-Za-z][A-Za-z0-9 _-]{0,39}$/;
const maxProps = 32;
const maxOptions = 24;

const list = (items: readonly string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} or ${items.at(-1)}` : (items[0] ?? "");

function checkCanvasParamBinding(
  name: string,
  prop: Record<string, unknown>,
  layer: Node,
  where: string,
  checks: TreeChecks,
): void {
  if (layer.type !== "canvas" || !checks.motions || typeof layer.motion !== "string") return;
  const motion = checks.motions[layer.motion];
  if (!record(motion) || !record(motion.params)) return;
  const declared = motion.params;
  const target = declared[name];
  if (!record(target)) {
    const known = Object.keys(declared);
    checks.report(
      where,
      `${name} isn't a declared param of motion ${layer.motion}${known.length ? ` (${known.join(", ")})` : ""}.`,
    );
    return;
  }
  const kind = prop.kind;
  if (kind === "variant") {
    if (target.kind !== "choice" || !Array.isArray(target.options)) {
      checks.report(
        where,
        `motion ${layer.motion}'s param ${name} is a ${String(target.kind)}, not a choice.`,
      );
      return;
    }
    const opts = Array.isArray(prop.options) ? (prop.options as string[]) : [];
    const unknown = opts.filter((opt) => !(target.options as unknown[]).includes(opt));
    if (unknown.length) {
      checks.report(
        where,
        `options: ${unknown.join(", ")} ${unknown.length === 1 ? "isn't" : "aren't"} allowed by motion ${layer.motion}'s ${name} (${(target.options as string[]).join(", ")}).`,
      );
    }
  } else if (kind === "toggle") {
    if (target.kind !== "toggle") {
      checks.report(
        where,
        `motion ${layer.motion}'s param ${name} is a ${String(target.kind)}, not a toggle.`,
      );
    }
  } else if (kind === "number") {
    if (target.kind !== "number") {
      checks.report(
        where,
        `motion ${layer.motion}'s param ${name} is a ${String(target.kind)}, not a number.`,
      );
      return;
    }
    const min = prop.min;
    const max = prop.max;
    const mMin = target.min;
    const mMax = target.max;
    if (
      typeof min === "number" &&
      typeof max === "number" &&
      typeof mMin === "number" &&
      typeof mMax === "number" &&
      (min < mMin || max > mMax)
    ) {
      checks.report(
        where,
        `min/max (${min}..${max}) must stay within motion ${layer.motion}'s ${name} bounds (${mMin}..${mMax}).`,
      );
    }
  }
}

function checkProp(
  name: string,
  prop: unknown,
  root: Node,
  at: string,
  checks: TreeChecks,
): boolean {
  const where = `${at}/props/${name}`;
  if (!propName.test(name)) {
    checks.report(where, "Name a property with a letter, then letters, digits, spaces, - or _.");
    return false;
  }
  if (!record(prop) || !(propKinds as readonly unknown[]).includes(prop.kind)) {
    checks.report(where, `kind: use ${list([...propKinds])}.`);
    return false;
  }
  const kind = prop.kind as Prop["kind"];
  if (kind === "variant") {
    const options = prop.options;
    if (
      !Array.isArray(options) ||
      !options.length ||
      options.length > maxOptions ||
      new Set(options).size !== options.length ||
      !options.every((option) => typeof option === "string" && propName.test(option))
    ) {
      checks.report(where, `options: give 1 to ${maxOptions} unique option names.`);
      return false;
    }
    if (typeof prop.default !== "string" || !options.includes(prop.default))
      checks.report(where, `default: use ${list(options as string[])}.`);
    if (prop.layer !== undefined) {
      const target = typeof prop.layer === "string" ? findNode(root, prop.layer) : undefined;
      if (!target) {
        checks.report(where, `layer: ${String(prop.layer)} isn't a layer of the component's root.`);
        return false;
      }
      if (target.type !== "canvas") {
        checks.report(
          where,
          `layer: ${target.id} is a ${target.type}; a variant property's layer binds a canvas.`,
        );
        return false;
      }
      checkCanvasParamBinding(name, prop, target, where, checks);
    }
    if (prop.deltas === undefined) return true;
    if (!record(prop.deltas)) {
      checks.report(where, "deltas: give { option: delta }.");
      return false;
    }
    for (const [option, delta] of Object.entries(prop.deltas)) {
      if (!options.includes(option))
        checks.report(where, `deltas: ${option} isn't one of the options.`);
      else checks.state(root, delta, `${where}/${option}`);
    }
    return true;
  }
  const layer = typeof prop.layer === "string" ? findNode(root, prop.layer) : undefined;
  if (!layer) {
    checks.report(where, `layer: ${String(prop.layer)} isn't a layer of the component's root.`);
    return false;
  }
  if (kind === "text") {
    if (layer.type !== "text")
      checks.report(where, `layer: ${layer.id} is a ${layer.type}; a text property sets a text.`);
    if (typeof prop.default !== "string") checks.report(where, "default: give the text.");
  } else if (kind === "icon") {
    if (layer.type !== "icon")
      checks.report(where, `layer: ${layer.id} is a ${layer.type}; an icon property sets an icon.`);
    if (typeof prop.default !== "string" || !prop.default)
      checks.report(where, "default: give an icon name from kit icons.");
    else if (checks.icon && !checks.icon(prop.default))
      checks.report(where, `default: ${unknownIconMessage(prop.default, checks.icon)}`);
  } else if (kind === "toggle") {
    if (typeof prop.default !== "boolean") checks.report(where, "default: give true or false.");
    if (layer.type === "canvas") checkCanvasParamBinding(name, prop, layer, where, checks);
  } else if (kind === "number") {
    if (layer.type !== "canvas")
      checks.report(
        where,
        `layer: ${layer.id} is a ${layer.type}; a number property binds a canvas.`,
      );
    const min = prop.min;
    const max = prop.max;
    const minOk = typeof min === "number" && Number.isFinite(min);
    const maxOk = typeof max === "number" && Number.isFinite(max);
    if (!minOk || !maxOk || min > max) {
      checks.report(where, "min/max: give finite numbers with min <= max.");
      return false;
    }
    if (
      prop.step !== undefined &&
      (typeof prop.step !== "number" || !Number.isFinite(prop.step) || prop.step <= 0)
    )
      checks.report(where, "step: give a positive finite number.");
    if (
      typeof prop.default !== "number" ||
      !Number.isFinite(prop.default) ||
      prop.default < min ||
      prop.default > max
    )
      checks.report(where, `default: give a finite number between ${min} and ${max}.`);
    if (layer.type === "canvas") checkCanvasParamBinding(name, prop, layer, where, checks);
  } else if (layer.type !== "frame")
    checks.report(where, `layer: ${layer.id} is a ${layer.type}; a slot is a frame.`);
  return true;
}

function cyclePath(
  components: Readonly<Record<string, unknown>>,
  start: string,
): string[] | undefined {
  const uses = (id: string) => {
    const item = components[id];
    return record(item) ? [...usedComponents([item.root, item.props])] : [];
  };
  const visit = (id: string, path: string[]): string[] | undefined => {
    for (const next of uses(id)) {
      if (next === start) return [...path, next];
      if (path.includes(next) || !Object.hasOwn(components, next)) continue;
      const found = visit(next, [...path, next]);
      if (found) return found;
    }
  };
  return visit(start, [start]);
}

function checkComponent(
  id: string,
  component: unknown,
  at: string,
  {
    checks,
    siblings,
    reported,
  }: {
    readonly checks: TreeChecks;
    readonly siblings: Readonly<Record<string, unknown>>;
    /** The components already told to hold themselves: a cycle is one problem. */
    readonly reported: Set<string>;
  },
) {
  if (!componentId.test(id)) {
    checks.report(at, "id: use 1 to 64 letters, digits, - or _.");
    return;
  }
  if (!record(component)) {
    checks.report(at, "Give { name, root, props? }.");
    return;
  }
  const extra = Object.keys(component).find(
    (key) => !["name", "root", "props", "kit"].includes(key),
  );
  if (extra) checks.report(at, `${extra} isn't part of a component.`);
  if (
    typeof component.name !== "string" ||
    !component.name.trim() ||
    [...component.name].length > limits.name
  )
    checks.report(at, "name: give a component name of up to 120 characters.");
  if (!checks.tree(component.root, at)) return;
  const root = component.root as Node;
  if (root.type !== "frame") checks.report(at, "root: a component's root is a frame.");
  const props = component.props;
  if (props !== undefined) {
    if (!record(props) || Object.keys(props).length > maxProps)
      checks.report(at, `props: give up to ${maxProps} properties by name.`);
    else {
      for (const [name, prop] of Object.entries(props)) checkProp(name, prop, root, at, checks);
      const slots = Object.values(props).filter((prop) => record(prop) && prop.kind === "slot");
      if (slots.length > 1) checks.report(at, "props: a component has one slot.");
    }
  }
  if (reported.has(id)) return;
  const cycle = cyclePath(siblings, id);
  if (cycle) {
    for (const item of cycle) reported.add(item);
    checks.report(at, `${cycle.join(" → ")} uses itself; a component can't hold itself.`);
  }
}

/** Every component's own rules: name, a frame root, properties that bind real layers, no cycles. */
export function checkComponents(
  value: unknown,
  report: TreeChecks["report"],
  /** Runs one component's check with what it reads, or skips it when it passed before. */
  each: (component: unknown, at: string, check: ComponentCheck) => void,
) {
  if (!record(value)) return report("components", "components: give { id: component }.");
  const entries = Object.entries(value);
  if (entries.length > limits.screens)
    return report("components", `A file holds up to ${limits.screens} components.`);
  const reported = new Set<string>();
  for (const [id, component] of entries) {
    const at = `components/${id}`;
    each(component, at, (checks, siblings) =>
      checkComponent(id, component, at, { checks, siblings, reported }),
    );
  }
}

/**
 * A component's properties checked before anything in the batch expands it: what expansion
 * can't draw (a variant without options, a slot on no layer) fails the step that wrote it.
 */
export function propsProblem(props: unknown, root: Node): string | undefined {
  if (props === undefined) return;
  if (!record(props)) return "props: give { name: property }.";
  for (const [name, prop] of Object.entries(props)) {
    let first: string | undefined;
    const checks: TreeChecks = {
      tree: () => true,
      state: () => {},
      report: (_at, message) => {
        first ??= message;
      },
    };
    if (checkProp(name, prop, root, "", checks)) continue;
    const message = first ?? "give a property.";
    return /^[a-z]+:/.test(message) ? `props.${name}.${message}` : `props.${name}: ${message}`;
  }
}

export type InnerFields = {
  readonly layer: string;
  readonly type: Node["type"];
  readonly fields: Readonly<Record<string, unknown>>;
};

const bares = new WeakMap<object, Node>();

/** The instance without its overrides and slot content: itself when it has none. */
function bareOf(node: Record<string, unknown>): Node {
  if (node.over === undefined && node.children === undefined) return node as unknown as Node;
  const known = bares.get(node);
  if (known) return known;
  const bare = { ...node, over: undefined, children: undefined } as unknown as Node;
  bares.set(node, bare);
  return bare;
}

/** An instance's props, slot content and overrides against its component. */
export function instanceProblems(
  node: Record<string, unknown>,
  components: Readonly<Record<string, unknown>>,
  icon?: (name: string) => boolean,
): { readonly problems: readonly string[]; readonly overrides: readonly InnerFields[] } {
  const component = components[String(node.of)];
  if (!record(component) || !record(component.root)) return { problems: [], overrides: [] };
  const name = String(component.name ?? node.of);
  const props = (record(component.props) ? component.props : {}) as Record<string, Prop>;
  const problems: string[] = [];
  const own = record(node.props) ? node.props : {};
  const named = Object.keys(props).filter((key) => props[key]?.kind !== "slot");
  for (const [key, value] of Object.entries(own)) {
    const prop = props[key];
    if (!prop || prop.kind === "slot") {
      problems.push(
        `props: ${key} isn't a property of ${name}${named.length ? ` (${named.join(", ")})` : ""}.`,
      );
      continue;
    }
    if (prop.kind === "variant" && !(typeof value === "string" && prop.options.includes(value)))
      problems.push(`props.${key}: use ${list(prop.options)}.`);
    if (prop.kind === "text" && typeof value !== "string")
      problems.push(`props.${key}: give text.`);
    if (prop.kind === "icon") {
      if (typeof value !== "string" || !value) problems.push(`props.${key}: give an icon name.`);
      else if (icon && !icon(value))
        problems.push(`props.${key}: ${unknownIconMessage(value, icon)}`);
    }
    if (prop.kind === "toggle" && typeof value !== "boolean")
      problems.push(`props.${key}: give true or false.`);
    if (
      prop.kind === "number" &&
      (typeof value !== "number" || !Number.isFinite(value) || value < prop.min || value > prop.max)
    )
      problems.push(`props.${key}: give a number from ${prop.min} to ${prop.max}.`);
  }
  if (node.children !== undefined && !Object.values(props).some((prop) => prop?.kind === "slot"))
    problems.push(
      `children: ${name} has no slot; give it a slot property, or detach this instance.`,
    );
  const id = String(node.id);
  const bare = bareOf(node);
  const expanded = expandChecked(bare, components as Components);
  problems.push(...expanded.problems);
  const overrides: InnerFields[] = [];
  for (const [key, fields] of Object.entries(record(node.over) ? node.over : {})) {
    const inner = findNode(expanded.tree, innerId(id, key));
    if (!inner || inner.id === id) problems.push(`over: ${key} isn't a layer inside ${name}.`);
    else if (!record(fields)) problems.push(`over.${key}: give fields.`);
    else overrides.push({ layer: key, type: inner.type, fields });
  }
  return { problems, overrides };
}

/** A screen whose instances, all drawn, pass the drawn-layer cap. */
export function drawnProblem(
  root: Node,
  components: Readonly<Record<string, unknown>>,
): string | undefined {
  return expandChecked(root, components as Components).problems.find((problem) =>
    problem.startsWith("Instances draw"),
  );
}
