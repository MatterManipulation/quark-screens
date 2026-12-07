// Edit ops for the width axis: the file's breakpoints, and `set` at a breakpoint, which
// writes the layer's `at` change instead of its own fields.
import { fail } from "./edit.js";
import { fieldAllowed, isFieldName, type NodeType } from "./fields.js";
import type { DesignFile, Node, Screen } from "./types.js";
import { checkField, normalizeNode } from "./validate.js";
import { dropBreakpoint, mergeAt, sameAtEveryWidth } from "./widths.js";

export type BreakpointsOp = {
  readonly op: "breakpoints";
  readonly set: Readonly<Record<string, number | null>>;
};

/** Name, change or remove breakpoints; a removed one takes its `at` changes with it. */
export function applyBreakpoints(file: DesignFile, op: BreakpointsOp, notes: string[]): DesignFile {
  let next: DesignFile = file;
  const breakpoints: Record<string, number> = { ...file.breakpoints };
  for (const [name, width] of Object.entries(op.set)) {
    if (width !== null) {
      breakpoints[name] = width;
      continue;
    }
    if (!Object.hasOwn(breakpoints, name))
      fail("breakpoints", `${name} isn't a breakpoint of this file.`);
    delete breakpoints[name];
    const dropped = dropBreakpoint({ pages: next.pages, components: next.components }, name);
    if (dropped.pages !== next.pages || dropped.components !== next.components) {
      notes.push(`Removed the ${name} changes along with the breakpoint.`);
      next = {
        ...next,
        pages: dropped.pages,
        ...(dropped.components && { components: dropped.components }),
      };
    }
  }
  const { breakpoints: _old, ...rest } = next;
  return Object.keys(breakpoints).length ? { ...rest, breakpoints } : rest;
}

/** The fields a `set` at breakpoint `name` gives one layer: its `at` with the change merged in. */
export function atFields(
  file: DesignFile,
  screen: Screen,
  node: Node,
  name: string,
  fields: Readonly<Record<string, unknown>>,
  where: string,
): Readonly<Record<string, unknown>> {
  const width = file.breakpoints?.[name];
  if (width === undefined) {
    const known = Object.keys(file.breakpoints ?? {});
    return fail(
      where,
      `at: ${name} isn't a breakpoint${known.length ? ` (${known.join(", ")})` : "; add it with op breakpoints first"}.`,
    );
  }
  if (width <= screen.w)
    fail(
      where,
      `at: ${name} (${width}) isn't wider than ${screen.name} (${screen.w}); set the field itself.`,
    );
  const normalized = normalizeNode({ id: node.id, type: node.type, ...fields }) as Record<
    string,
    unknown
  >;
  const change: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(normalized)) {
    if (key === "id" || key === "type") continue;
    if (sameAtEveryWidth.has(key))
      fail(where, `${key} is the same at every width; set it without at.`);
    if (!isFieldName(key)) fail(where, `${key} isn't a layer field. Read kit fields.`);
    if (!fieldAllowed(node.type as NodeType, key as never))
      fail(where, `${key} doesn't apply to a ${node.type}.`);
    if (value !== null) {
      const problem = checkField(key as never, value, node.type as NodeType);
      if (problem) fail(where, `${key} ${problem}.`);
    }
    change[key] = value;
  }
  return { at: mergeAt(node.at, name, change) };
}
