// An agent's proposal is a set of options on one base: one unnamed change, or up to three
// named directions ("A · Calm", "B · Bold"), each a whole design. An option may promise a
// boundary, layers, screens, components or tokens it leaves as they are; every write is
// checked against it.

import { cleanLine } from "./brief.js";
import { allScreens } from "./edit.js";
import { withLibraries } from "./library-view.js";
import { findNode, stateTree } from "./states.js";
import { type DesignFile, limits } from "./types.js";

export type ProposalOption = {
  /** Empty for a change without options. */
  readonly name: string;
  readonly doc: DesignFile;
  readonly boundary?: readonly string[];
};

/** What an unnamed change is called once named options join it. */
export const EARLIER = "Earlier";

const json = (value: unknown) => JSON.stringify(value);
const listed = (options: readonly ProposalOption[]) =>
  options.map((option) => option.name || EARLIER).join(", ");

export type Target =
  | { readonly kind: "write"; readonly options: readonly ProposalOption[]; readonly index: number }
  | { readonly kind: "refuse"; readonly problem: string };

/**
 * Where an edit writes: the named option, a new one started from the base, or the one
 * change there is. Naming the first option keeps an earlier unnamed change as "Earlier".
 */
export function targetOption(
  options: readonly ProposalOption[],
  name: string | undefined,
  base: DesignFile,
): Target {
  if (name === undefined) {
    if (options.length <= 1)
      return {
        kind: "write",
        options: options.length ? options : [{ name: "", doc: base }],
        index: 0,
      };
    return {
      kind: "refuse",
      problem: `option: name the one to change (${listed(options)}).`,
    };
  }
  const clean = cleanLine(name);
  if (!clean || [...clean].length > limits.optionName)
    return {
      kind: "refuse",
      problem: `option: give a short name of up to ${limits.optionName} characters.`,
    };
  const named = options.map((option) =>
    option.name ? option : { ...option, name: options.length ? EARLIER : "" },
  );
  const found = named.findIndex((option) => option.name.toLowerCase() === clean.toLowerCase());
  if (found >= 0) return { kind: "write", options: named, index: found };
  if (named.length >= limits.options)
    return {
      kind: "refuse",
      problem: `option: you have ${limits.options} already (${listed(named)}); change one of them.`,
    };
  return { kind: "write", options: [...named, { name: clean, doc: base }], index: named.length };
}

/** Each boundary name as one thing in the base: a token, component, screen or layer. */
export function boundaryProblem(input: DesignFile, names: readonly string[]): string | undefined {
  if (names.length > limits.boundary)
    return `boundary: name up to ${limits.boundary} layers, screens or tokens.`;
  const base = withLibraries(input);
  const screens = allScreens(base);
  const missing = names.filter(
    (name) =>
      !Object.hasOwn(base.tokens.set, name) &&
      !Object.hasOwn(base.components ?? {}, name) &&
      !screens.some((screen) => screen.id === name || findNode(screen.root, name)),
  );
  if (missing.length)
    return `boundary: ${missing.slice(0, 4).join(", ")} isn't a layer, screen, component or token of the design.`;
}

/** Every drawing of a layer: its Default tree and each state, on each screen that has it. */
function layerViews(doc: DesignFile, id: string): string {
  return json(
    allScreens(doc).flatMap((screen) =>
      [undefined, ...(screen.states ?? []).map((state) => state.id)].map((state) => [
        screen.id,
        state ?? "default",
        findNode(stateTree(screen, state), id) ?? null,
      ]),
    ),
  );
}

/** The boundary names this design changed from the base. */
export function brokenBoundary(
  baseFile: DesignFile,
  docFile: DesignFile,
  names: readonly string[],
): readonly string[] {
  const base = withLibraries(baseFile);
  const doc = withLibraries(docFile);
  const screenIn = (file: DesignFile, id: string) =>
    allScreens(file).find((screen) => screen.id === id);
  return names.filter((name) => {
    if (Object.hasOwn(base.tokens.set, name))
      return json(base.tokens.set[name]) !== json(doc.tokens.set[name]);
    if (Object.hasOwn(base.components ?? {}, name))
      return json(base.components?.[name]) !== json(doc.components?.[name]);
    const screen = screenIn(base, name);
    if (screen) return json(screen) !== json(screenIn(doc, name));
    return layerViews(base, name) !== layerViews(doc, name);
  });
}

/** The option a person picked, by name; the first when that name is gone. */
export function pickOption<T extends { readonly name: string }>(
  options: readonly T[],
  picked: string | undefined,
): T | undefined {
  return options.find((option) => option.name === picked) ?? options[0];
}
