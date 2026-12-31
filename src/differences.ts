// What an edit changed, by name, read from the design before and after it and never from its
// ops: so it is right for a restore, a merge on an older base, or a state added and taken away.
import { fitting, sizeOf } from "./answer-budget.js";
import type { changes } from "./changes.js";
import { drawnTree } from "./model/components.js";
import { allScreens, screenById } from "./model/edit.js";
import { effectiveComponents, effectiveMotions } from "./model/library-view.js";
import { usedMotions } from "./model/motions.js";
import type { DesignFile } from "./model/types.js";

type Item = { readonly id: string };
const alike = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
const keyed = (items: object = {}): Readonly<Record<string, unknown>> =>
  Array.isArray(items)
    ? Object.fromEntries(items.map((item: Item) => [item.id, item]))
    : { ...items };

/** The names (or IDs) whose values differ, those only on one side marked new or removed. */
export function differing(before?: object, after?: object): string[] {
  const [was, now] = [keyed(before), keyed(after)];
  return Object.keys({ ...was, ...now }).flatMap((name) => {
    if (!Object.hasOwn(was, name)) return `${name} (new)`;
    if (!Object.hasOwn(now, name)) return `${name} (removed)`;
    return alike(was[name], now[name]) ? [] : name;
  });
}

/** Screens drawn differently, or only their states (`home:busy`) when nothing else of them is. */
const screensOf = (
  before: DesignFile,
  after: DesignFile,
  screens: readonly string[],
  redrawn: readonly string[],
) =>
  [...new Set([...screens, ...redrawn])].flatMap((id) => {
    const [was, now] = [screenById(before, id), screenById(after, id)];
    if (!was || !now) return `${id} (${now ? "new" : "removed"})`;
    const states = differing(was.states, now.states).map((state) => `${id}:${state}`);
    const whole = redrawn.includes(id) || !alike({ ...was, states: 0 }, { ...now, states: 0 });
    return whole ? id : states;
  });

/** Links by where they start and what sets them off: `a:busy/retry`, `a · event · Code read`. */
const linksOf = ({ links = [] }: DesignFile) =>
  links.map((link) => {
    const { screen, state, layer } = link.from;
    const place = `${screen}${state ? `:${state}` : ""}${layer ? `/${layer}` : ""}`;
    const by = [place, link.on !== "press" && link.on, link.event, link.label];
    return { ...link, id: by.filter(Boolean).join(" · ") };
  });

/** Pages by name and by the screens both designs have, in order. */
const pagesOf = (file: DesignFile, other: DesignFile) =>
  file.pages.map(({ id, name, screens }) => ({
    id,
    name,
    screens: screens.flatMap((screen) => (screenById(other, screen.id) ? screen.id : [])),
  }));

/** Every part of the design that differs, by name; a part that is the same isn't in it. */
export function differences(
  before: DesignFile,
  after: DesignFile,
  counted: ReturnType<typeof changes>,
) {
  const plain = ["libraries", "breakpoints", "data", "checks", "journeys"] as const;
  const rest = ({ start, brief, tokens, pages }: DesignFile, other: DesignFile) => ({
    start,
    brief,
    modes: tokens.modes,
    "page order": pages.map(({ id }) => id).filter((id) => other.pages.some((p) => p.id === id)),
  });
  // A library linked or unlinked is named itself, not each part it brings or takes along.
  const inBoth = (name: string) => {
    const [kit = "", part] = name.split(".");
    return !part || Boolean(before.libraries?.[kit] && after.libraries?.[kit]);
  };
  const [was = {}, now = {}] = [before, after].map(effectiveComponents);
  const motions = differing(effectiveMotions(before), effectiveMotions(after)).filter(inBoth);
  // A motion that changed plays differently on every screen that draws it.
  const plays = (tree: unknown) => [...usedMotions(tree)].some((id) => motions.includes(id));
  const moved = (motions.length ? allScreens(after) : []).filter((screen) =>
    [undefined, ...(screen.states ?? [])].some((s) => plays(drawnTree(after, screen, s?.id))),
  );
  const parts: (readonly [string, readonly string[]])[] = [
    [
      "changed",
      screensOf(before, after, counted.screens, [...counted.redrawn, ...moved.map(({ id }) => id)]),
    ],
    ["components", differing(was, now).filter(inBoth)],
    ["motions", motions],
    ["links", differing(linksOf(before), linksOf(after))],
    ["pages", differing(pagesOf(before, after), pagesOf(after, before))],
    ...plain.map((part) => [part, differing(before[part], after[part])] as const),
    ["also", differing(rest(before, after), rest(after, before))],
  ];
  return parts.filter(([, names]) => names.length);
}

/** Names within `room` bytes, and how many more there are, with where to read them. */
export function atMost(names: readonly string[], room = 4096, where = ""): readonly string[] {
  const { taken, next } = fitting(names, 0, room, sizeOf);
  if (next === undefined) return names;
  return [...taken, `and ${names.length - next} more${where}`];
}
