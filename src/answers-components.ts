// What agents read about components: a one-line signature each in outline, one
// component's tree in read, and the kit topic. Short on purpose.

import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import { withLibraries } from "./model/library-view.js";
import type { Components, DesignFile, Node, Prop } from "./model/types.js";

const signature = (name: string, prop: Prop) =>
  prop.kind === "variant" ? `${name} ${prop.options.join("|")}` : `${name} ${prop.kind}`;

/** `{ id: "Name: label text, state rest|pressed" }`, or nothing when the file has none. */
export function componentsOutline(components: Components | undefined) {
  const entries = Object.entries(components ?? {});
  if (!entries.length) return {};
  return {
    components: Object.fromEntries(
      entries.map(([id, item]) => {
        const props = Object.entries(item.props ?? {}).map(([name, prop]) => signature(name, prop));
        return [id, props.length ? `${item.name}: ${props.join(", ")}` : item.name];
      }),
    ),
  };
}

type Shown = Omit<Node, "children"> & { readonly children?: readonly Shown[] | number };

function trim(node: Node, depth: number | undefined): Shown {
  if (depth === undefined || !node.children) return node as Shown;
  if (depth <= 1) return { ...node, children: node.children.length };
  return { ...node, children: node.children.map((child) => trim(child, depth - 1)) };
}

export type ComponentAnswer = {
  readonly rev: number;
  readonly component: {
    readonly id: string;
    readonly name: string;
    readonly props?: Readonly<Record<string, Prop>>;
  };
  readonly tree: Shown | null;
  readonly more?: string;
  readonly cursor?: number;
};

/** One component's root (or a layer of it) and its properties; a wide layer list is paged by `cursor`. */
export function readComponent(
  input: DesignFile,
  rev: number,
  id: string,
  layer?: string,
  depth?: number,
  cursor = 0,
): ComponentAnswer | undefined {
  const file = withLibraries(input);
  const component = file.components?.[id];
  if (!component) return undefined;
  const find = (node: Node): Node | undefined =>
    node.id === layer ? node : (node.children ?? []).map(find).find(Boolean);
  const root = layer === undefined ? component.root : find(component.root);
  const head = {
    rev,
    component: { id, name: component.name, ...(component.props && { props: component.props }) },
  };
  if (!root) return { ...head, tree: null };
  const shown = trim(root, depth);
  if (cursor === 0 && sizeOf({ ...head, tree: shown }) <= answerBudget)
    return { ...head, tree: shown };
  const kids: readonly Shown[] = Array.isArray(shown.children) ? shown.children : [];
  const room = answerBudget - sizeOf({ ...head, tree: { ...shown, children: [] } }) - pageNote;
  const { taken, next } = fitting(kids, cursor, room, sizeOf, (child) =>
    Array.isArray(child.children) ? { ...child, children: child.children.length } : child,
  );
  return {
    ...head,
    tree: { ...shown, children: taken },
    ...(next !== undefined && {
      more: `The layers of ${root.id} go on; read again with cursor ${next}.`,
      cursor: next,
    }),
  };
}

export const componentsKit = {
  notes: [
    "A component is a reusable frame. An instance draws it: {type:instance,of,props?,over?}; its own box fields (w,h,grow,margin,pins) and layout (dir,gap,pad,align,justify,wrap) win over the root's; set one to null to take the component's again.",
    "props: text {layer,default} sets a text; icon {layer,default} sets an icon; toggle {layer,default} shows or hides a layer (or sets a boolean canvas param); number {layer,min,max,step?,default} sets a numeric canvas param; variant {options (names start with a letter),default,layer?,deltas?:{option:delta}} applies deltas, or sets a canvas param when layer targets a canvas; slot {layer}: the instance's children fill that frame (one slot per component). Toggles apply after variant deltas, so a shown toggle wins over a delta hiding its layer. Control states are a variant named state.",
    "Inner layers are instanceId/innerId. set on one writes the instance's override, or its prop when the field is bound; null restores the component's value. set of props or over on an instance merges by key; a variant delta's set of props or over replaces them whole.",
    "read component:id shows its tree; read expand:true draws instances. make_component turns a frame into a component in place; detach turns an instance back into layers.",
    'A linked library\'s components are <kit>.<id> (of:"studio.button"); they change in their library, not here.',
  ],
  ops: {
    component:
      '{"op":"component","id":"button","name"?:"Button","root"?:{frame…},"props"?:{…}|null} — add or replace',
    remove_component: '{"op":"remove_component","id":"button"} — refuses while used',
    make_component:
      '{"op":"make_component","screen":"home","layer":"dock","id":"dock","name"?:"Dock"}',
    detach: '{"op":"detach","screen":"home","layer":"save"}',
  },
  example: [
    {
      op: "component",
      id: "button",
      name: "Button",
      root: {
        type: "frame",
        dir: "row",
        gap: 8,
        h: 48,
        pad: [0, 16],
        align: "center",
        radius: "{radius.sm}",
        fill: "{color.accent}",
        children: [
          { id: "icon", type: "icon", icon: "plus", size: 16, color: "{color.on-accent}" },
          {
            id: "label",
            type: "text",
            text: "Add",
            font: "{type.button}",
            color: "{color.on-accent}",
          },
        ],
      },
      props: {
        label: { kind: "text", layer: "label", default: "Add" },
        icon: { kind: "toggle", layer: "icon", default: true },
        state: {
          kind: "variant",
          options: ["rest", "pressed", "disabled"],
          default: "rest",
          deltas: {
            pressed: { set: { opacity: 0.82 } },
            disabled: {
              set: { fill: "{color.raised}" },
              edit: [
                { id: "icon", delta: { set: { color: "{color.text-faint}" } } },
                { id: "label", delta: { set: { color: "{color.text-faint}" } } },
              ],
            },
          },
        },
      },
    },
    {
      op: "layer",
      screen: "home",
      node: {
        id: "save",
        type: "instance",
        of: "button",
        w: "fill",
        props: { label: "Save", icon: false },
      },
    },
    { op: "set", screen: "home", layers: ["save/label"], fields: { text: "Save draft" } },
  ],
};
