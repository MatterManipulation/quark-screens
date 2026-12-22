// A component drawn alone for `look`: a stand-in screen holding one instance, on the
// ground the first screen that uses it stands on, with one state per variant option and
// per toggle flipped, so the screen picture pipeline draws and labels each. The picture
// crops to the sheet frame, which hugs the component and its margin.

import { innerId, screensUsing } from "./components.js";
import { allScreens } from "./edit.js";
import { withLibraries } from "./library-view.js";
import { diffNode } from "./states.js";
import {
  type Component,
  type DesignFile,
  limits,
  type Node,
  type PropValue,
  type Screen,
  type ScreenState,
} from "./types.js";

/** Room around the component, so its edges and shadows show. */
const margin = 16;
/** Width for a component that fills its parent, when no width is asked. */
const fillWidth = 360;
const instanceId = "component";
/** The frame a component's picture crops to. */
export const sheetLayer = "sheet";

/** The ID a layer of the component has in the sheet: the instance itself for its `root`. */
export const sheetInner = (layer: string, root?: string) =>
  layer === root ? instanceId : innerId(instanceId, layer);

/** A sheet layer's ID as the component names it, as `layer` takes it (its `root` for the
 * instance that draws it); undefined for the sheet's own layers. */
export const sheetOuter = (id: string, root?: string): string | undefined =>
  id === instanceId
    ? root
    : id.startsWith(`${instanceId}/`)
      ? id.slice(instanceId.length + 1)
      : undefined;

export type ComponentSheet = {
  readonly screen: Screen;
  /** The component's root layer, which the sheet's instance draws. */
  readonly root: string;
  /** The state ID for a state ID, an option's name or "default". */
  readonly find: (name: string) => string | undefined;
};

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "case"
  );
}

type Case = {
  readonly name: string;
  readonly option: string;
  readonly props: Readonly<Record<string, PropValue>>;
};

/** Each variant option, then each toggle flipped; the defaults are Default. */
function casesOf(props: NonNullable<Component["props"]>): Case[] {
  const entries = Object.entries(props);
  const variants = entries.flatMap(([name, prop]): Case[] =>
    prop.kind === "variant"
      ? prop.options
          .filter((option) => option !== prop.default)
          .map((option) => ({ name, option, props: { [name]: option } }))
      : [],
  );
  const toggles = entries.flatMap(([name, prop]): Case[] =>
    prop.kind === "toggle"
      ? [{ name, option: prop.default ? "off" : "on", props: { [name]: !prop.default } }]
      : [],
  );
  return [...variants, ...toggles];
}

export function componentSheet(
  input: DesignFile,
  id: string,
  width?: number,
): ComponentSheet | undefined {
  const file = withLibraries(input);
  const component = file.components?.[id];
  if (!component) return undefined;
  const using = screensUsing(file, new Set([id]));
  const ground = allScreens(file).find((screen) => using.has(screen.id))?.root.fill;
  const own = component.root.w;
  const w = width ?? (typeof own === "number" ? own + margin * 2 : fillWidth);
  const rootWith = (props?: Case["props"]): Node => ({
    id: "root",
    type: "frame",
    children: [
      {
        id: sheetLayer,
        type: "frame",
        pad: margin,
        ...(ground !== undefined && { fill: ground }),
        children: [{ id: instanceId, type: "instance", of: id, ...(props && { props }) }],
      },
    ],
  });
  const root = rootWith();
  const taken = new Set(["default"]);
  const options = new Map<string, string>();
  const states: ScreenState[] = casesOf(component.props ?? {})
    .slice(0, limits.states)
    .map((item) => {
      const stem = slug(`${item.name}-${item.option}`);
      let stateId = stem;
      for (let n = 2; taken.has(stateId); n++) stateId = `${stem}-${n}`;
      taken.add(stateId);
      if (!options.has(item.option)) options.set(item.option, stateId);
      return {
        id: stateId,
        name: `${item.name}: ${item.option}`,
        delta: diffNode(root, rootWith(item.props)),
      };
    });
  const screen: Screen = {
    id: `component-${id}`.slice(0, 64),
    name: component.name,
    w,
    h: "hug",
    x: 0,
    y: 0,
    root,
    ...(states.length > 0 && { states }),
  };
  return {
    screen,
    root: component.root.id,
    find: (name) => (name === "default" || taken.has(name) ? name : options.get(name)),
  };
}
