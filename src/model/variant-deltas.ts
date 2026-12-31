// A component's variant deltas, as an agent writes them: an edit may name any layer of the
// component by its ID, at whatever depth it sits, and lands on that layer. A name that isn't
// a layer of the component is refused, saying how to reach what it meant.
import { findNode, pruneDelta } from "./states.js";
import type { Node, NodeDelta, Prop } from "./types.js";

type Props = Readonly<Record<string, Prop>>;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function idsOf(node: Node, into = new Set<string>()): Set<string> {
  into.add(node.id);
  for (const child of node.children ?? []) idsOf(child, into);
  return into;
}

/** The layer IDs a delta edits or removes, at every depth; undefined when its shape is off. */
function named(delta: unknown, into: string[] = []): string[] | undefined {
  if (!record(delta)) return undefined;
  if (delta.remove !== undefined) {
    if (!Array.isArray(delta.remove)) return undefined;
    for (const id of delta.remove) if (typeof id === "string") into.push(id);
  }
  if (delta.edit === undefined) return into;
  if (!Array.isArray(delta.edit)) return undefined;
  for (const item of delta.edit) {
    if (!record(item) || typeof item.id !== "string") return undefined;
    into.push(item.id);
    if (!named(item.delta, into)) return undefined;
  }
  return into;
}

const sample = (ids: ReadonlySet<string>) => {
  const list = [...ids];
  return `${list.slice(0, 12).join(", ")}${list.length > 12 ? ", …" : ""}`;
};

/**
 * A variant whose `layer` is one inside the component means its changes for that layer: each is
 * an edit of it. A canvas's `layer` binds a param and stays.
 */
function aimed(prop: Extract<Prop, { kind: "variant" }>, root: Node): typeof prop {
  const target = prop.layer === undefined ? undefined : findNode(root, prop.layer);
  if (!target || target.type === "canvas") return prop;
  const { layer: id, ...rest } = prop;
  if (id === root.id) return rest;
  const deltas = Object.entries(prop.deltas ?? {}).map(([option, delta]) => {
    const { edit = [], ...own } = record(delta) ? (delta as NodeDelta) : {};
    const move = Object.keys(own).length > 0 && Array.isArray(edit);
    return [option, move ? { edit: [{ id: target.id, delta: own }, ...edit] } : delta];
  });
  return { ...rest, deltas: Object.fromEntries(deltas) };
}

/**
 * Each variant's delta with its edits on the layers they name, wherever those sit in `root`.
 * Returns a problem when a delta names a layer the component doesn't have.
 */
export function homeVariants(
  props: Props | undefined,
  root: Node,
  component: string,
): { readonly props?: Props; readonly problem?: string } {
  if (!props) return { props };
  const ids = idsOf(root);
  let changed = false;
  const out: Record<string, Prop> = {};
  for (const [name, sent] of Object.entries(props)) {
    if (!record(sent) || sent.kind !== "variant" || !record(sent.deltas)) {
      out[name] = sent;
      continue;
    }
    const prop = aimed(sent, root);
    if (prop !== sent) changed = true;
    const deltas: Record<string, NodeDelta> = {};
    for (const [option, delta] of Object.entries(prop.deltas ?? {})) {
      const names = named(delta);
      // A delta of the wrong shape is left for the checks, which say what's wrong with it.
      if (!names || record((delta as Record<string, unknown>).replace)) {
        deltas[option] = delta;
        continue;
      }
      const twice = names.find((id, index) => id === root.id || names.indexOf(id) !== index);
      if (twice !== undefined) {
        const problem =
          twice === root.id
            ? `props.${name} (${option}): ${twice} is the component's root; put its changes in the delta's own set.`
            : `props.${name} (${option}): ${twice} is edited twice; give each layer one edit.`;
        return { problem };
      }
      const missing = names.find((id) => !ids.has(id));
      if (missing !== undefined) {
        const inside = missing.includes("/")
          ? " A layer inside an instance changes through that instance's over or props."
          : "";
        const problem = `props.${name} (${option}): ${missing} isn't a layer of ${component} (${sample(ids)}). Name the layer by its own ID; an edit reaches it at any depth.${inside}`;
        return { problem };
      }
      const homed = pruneDelta(root, delta);
      if (JSON.stringify(homed) !== JSON.stringify(delta)) changed = true;
      deltas[option] = homed;
    }
    out[name] = { ...prop, deltas };
  }
  return { props: changed ? out : props };
}
