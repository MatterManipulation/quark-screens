// What `try` finds that never blocks a save: words below AA contrast, set touch targets under
// 44 px, raw colours a token already names, and layers that look pressable but lead nowhere.
// All from the model, over every state and mode. What needs the laid-out screen (cut-off
// text, hugging sizes) is measured by `look`.

import { colourKey } from "./colour.js";
import { contrastIssues, isDisabled } from "./contrast.js";
import { shownTree, templateOf } from "./data.js";
import { allScreens } from "./edit.js";
import { fields } from "./fields.js";
import { withLibraries } from "./library-view.js";
import { linksAt, type Step, stepKey } from "./routes.js";
import { makeResolver, tokenPath, tokenValue } from "./tokens.js";
import type { DesignFile, Node, Screen } from "./types.js";

export const findingKinds = ["contrast", "touch", "unlinked", "raw colour"] as const;
export type FindingKind = (typeof findingKinds)[number];

export type Finding = {
  readonly kind: FindingKind;
  readonly screen: string;
  readonly layer: string;
  readonly says: string;
  /** The steps and modes it shows in: "default", "failed", "loading · dark". */
  readonly in: readonly string[];
};

/** Widest screen the 44 × 44 touch rule applies to (as in look). */
const phoneWidth = 520;
const touchMin = 44;
/** Longest label a button-like frame holds. */
const buttonWords = 32;
const colourFields = Object.entries(fields)
  .filter(([, spec]) => spec.kind === "color" || spec.kind === "paint")
  .map(([name]) => name as keyof typeof fields);

export const stepsOf = (screen: Screen): Step[] => [
  { screen: screen.id },
  ...(screen.states ?? []).map((state) => ({ screen: screen.id, state: state.id })),
];
export const modesOf = (file: DesignFile, screen: Screen): readonly string[] =>
  screen.mode ? [screen.mode] : file.tokens.modes;

function* layers(node: Node, parentHidden = false): Generator<Node> {
  if (node.hidden === true || parentHidden) return;
  yield node;
  for (const child of node.children ?? []) yield* layers(child);
}

/** Colour tokens by the colour they hold, per mode they hold it in. */
function tokenColours(file: DesignFile): Map<string, string[]> {
  const byColour = new Map<string, string[]>();
  for (const [name, token] of Object.entries(file.tokens.set)) {
    if (token.type !== "color") continue;
    const values = file.tokens.modes.map((mode) => [mode, tokenValue(file.tokens, name, mode)]);
    const same = new Set(values.map(([, value]) => String(value))).size === 1;
    for (const [mode, value] of values) {
      const key = typeof value === "string" ? colourKey(value) : undefined;
      if (!key) continue;
      const words = same ? `{${name}}` : `{${name}} in ${mode}`;
      const list = byColour.get(key) ?? [];
      if (!list.includes(words)) byColour.set(key, [...list, words]);
    }
  }
  return byColour;
}

const disabledLook = (node: Node) => isDisabled(node) || (node.children ?? []).some(isDisabled);

/** A frame that reads as a button: a filled or outlined, rounded box of a few words and icons. */
export function looksPressable(node: Node, isRoot: boolean): boolean {
  if (isRoot || node.type === "field" || node.type === "text" || node.type === "image")
    return false;
  if (typeof node.label === "string" && (node.type === "frame" || node.type === "icon"))
    return true;
  if (node.type !== "frame" || typeof node.repeat === "string") return false;
  const kids = node.children ?? [];
  const boxed = node.fill !== undefined || node.stroke !== undefined;
  const rounded = node.radius !== undefined && node.radius !== 0;
  // One short label, perhaps with an icon or two: a stat tile or a note card has more words.
  const texts = kids.filter((kid) => kid.type === "text");
  const label = texts.length === 1 && String(texts[0]?.text ?? "").length <= buttonWords;
  const plain = kids.length <= 3 && kids.every((kid) => kid.type === "text" || kid.type === "icon");
  const short = typeof node.h !== "number" || node.h <= 72;
  return boxed && rounded && label && plain && short;
}

type Add = (kind: FindingKind, layer: string, says: string, where: string) => void;

function unlinked(tree: Node, pressed: ReadonlySet<string>, where: string, add: Add) {
  const walk = (node: Node, linked: boolean) => {
    if (node.hidden === true) return;
    const here = linked || pressed.has(templateOf(node.id));
    if (
      !here &&
      looksPressable(node, node === tree) &&
      !disabledLook(node) &&
      ![...layers(node)].some((inner) => pressed.has(templateOf(inner.id)))
    )
      add("unlinked", templateOf(node.id), "looks pressable but has no link", where);
    for (const child of node.children ?? []) walk(child, here);
  };
  walk(tree, false);
}

function touch(
  tree: Node,
  pressed: ReadonlySet<string>,
  file: DesignFile,
  mode: string,
  where: string,
  add: Add,
) {
  const resolve = makeResolver(file.tokens, mode);
  for (const node of layers(tree)) {
    if (!pressed.has(templateOf(node.id))) continue;
    const side = (value: unknown) => {
      const px = resolve.value(value);
      return typeof px === "number" ? px : undefined;
    };
    const w = side(node.w) ?? (node.type === "icon" ? side(node.size) : undefined);
    const h = side(node.h) ?? (node.type === "icon" ? side(node.size) : undefined);
    if ((w !== undefined && w < touchMin) || (h !== undefined && h < touchMin))
      add("touch", templateOf(node.id), `${w ?? "hug"}×${h ?? "hug"} px (44×44 needed)`, where);
  }
}

function rawColours(tree: Node, byColour: ReadonlyMap<string, string[]>, where: string, add: Add) {
  for (const node of layers(tree))
    for (const field of colourFields) {
      const value = node[field];
      if (typeof value !== "string" || tokenPath(value) || value.includes("gradient")) continue;
      const key = colourKey(value);
      const names = key && key.split(",")[3] !== "0" ? byColour.get(key) : undefined;
      if (names)
        add(
          "raw colour",
          templateOf(node.id),
          `${field} ${value} is ${names.slice(0, 2).join(", ")}`,
          where,
        );
    }
}

/** Every finding on every screen, each once with the steps and modes it shows in. */
export function findings(
  input: DesignFile,
  screens: readonly Screen[] = allScreens(input),
): Finding[] {
  const file = withLibraries(input);
  const found = new Map<string, Finding>();
  const byColour = tokenColours(file);
  for (const screen of screens) {
    const add: Add = (kind, layer, says, where) => {
      const key = JSON.stringify([kind, screen.id, layer, says]);
      const prior = found.get(key);
      if (!prior) found.set(key, { kind, screen: screen.id, layer, says, in: [where] });
      else if (!prior.in.includes(where)) found.set(key, { ...prior, in: [...prior.in, where] });
    };
    const modes = modesOf(file, screen);
    for (const step of stepsOf(screen)) {
      const tree = shownTree(file, screen, step.state);
      const state = step.state ?? "default";
      const pressed = new Set(
        linksAt(file, step, { tree })
          .filter((link) => (link.on ?? "press") === "press" && link.from.layer !== undefined)
          .map((link) => link.from.layer as string),
      );
      unlinked(tree, pressed, state, add);
      rawColours(tree, byColour, state, add);
      for (const mode of modes) {
        const where = modes.length > 1 ? `${state} · ${mode}` : state;
        if (screen.w <= phoneWidth) touch(tree, pressed, file, mode, state, add);
        for (const issue of contrastIssues(tree, file.tokens, mode))
          add(
            "contrast",
            templateOf(issue.layer),
            `${issue.ratio}:1 (needs ${issue.needs}:1)`,
            where,
          );
      }
    }
  }
  return [...found.values()];
}

export { stepKey };
