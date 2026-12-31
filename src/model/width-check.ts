// Checks for the width axis: the file's breakpoints, a screen's widths and safe areas,
// and a state's keyboard. validate.ts calls these; each reports in plain words.
import { deltaShape } from "./node-check.js";
import { applyDelta, findNode } from "./states.js";
import { limits, type Node, type NodeDelta } from "./types.js";
import { widthLimits } from "./widths.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const deviceWidth = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 120 && (value as number) <= limits.device;
const breakpointName = /^[a-z][a-z0-9-]{0,23}$/;

/** The breakpoint names, when the file's breakpoints hold together. */
export function checkBreakpoints(
  value: unknown,
  report: (at: string, message: string) => void,
): ReadonlySet<string> {
  if (value === undefined) return new Set();
  if (!record(value) || Object.keys(value).length > widthLimits.breakpoints) {
    report(
      "breakpoints",
      `breakpoints: give up to ${widthLimits.breakpoints} named widths, like { "tablet": 768, "desk": 1280 }.`,
    );
    return new Set();
  }
  const seen = new Map<number, string>();
  for (const [name, width] of Object.entries(value)) {
    if (!breakpointName.test(name))
      report("breakpoints", `breakpoints: name ${name} with lowercase letters, like desk.`);
    else if (!deviceWidth(width))
      report("breakpoints", `breakpoints: ${name} is a width in px, 120 to 4000.`);
    else if (seen.has(width as number))
      report(
        "breakpoints",
        `breakpoints: ${name} and ${seen.get(width as number)} are both ${width}.`,
      );
    else seen.set(width as number, name);
  }
  return new Set(Object.keys(value));
}

/** A screen's widths and safe areas. */
export function checkScreenWidths(
  screen: Record<string, unknown>,
  report: (message: string) => void,
): void {
  const widths = screen.widths;
  if (
    widths !== undefined &&
    !(Array.isArray(widths) && widths.length <= widthLimits.widths + 1 && widths.every(deviceWidth))
  )
    report(`widths: give up to ${widthLimits.widths + 1} widths in px, 120 to 4000.`);
  const insets = screen.insets;
  if (
    insets !== undefined &&
    !(
      Array.isArray(insets) &&
      insets.length === 2 &&
      insets.every((n) => Number.isInteger(n) && n >= 0 && n <= 200)
    )
  )
    report("insets: give [top, bottom] in px, 0 to 200.");
}

/** Every layer in a tree is one, and holds a list of them. */
const isTree = (node: unknown): boolean =>
  record(node) &&
  (node.children === undefined || (Array.isArray(node.children) && node.children.every(isTree)));

/** A state's keyboard: true, or a field it focuses in that state. */
export function checkStateKeyboard(
  root: Node,
  state: Record<string, unknown>,
  report: (message: string) => void,
): void {
  const keyboard = state.keyboard;
  if (keyboard === true) return;
  if (typeof keyboard !== "string") {
    report("keyboard: give true or a field's layer ID.");
    return;
  }
  // A delta that doesn't read, or draws no tree, was refused with its state.
  if (!deltaShape({ problems: [] }, state.delta, "", 1)) return;
  const tree = applyDelta(root, state.delta as NodeDelta);
  if (!isTree(tree)) return;
  const field = findNode(tree, keyboard);
  if (field?.type !== "field")
    report(`keyboard: ${keyboard} isn't a field in this state; give true or a field's ID.`);
}
