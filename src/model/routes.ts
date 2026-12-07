// Routes: what a person can do from each step, and what `try` reports.

import type { SampleChoice } from "./data.js";
import { allScreens, screenById } from "./edit.js";
import { findNode } from "./states.js";
import type { DesignFile, Link, Node } from "./types.js";
import { shownAt } from "./widths.js";

export type Step = { readonly screen: string; readonly state?: string };
export const stepKey = (step: Step) =>
  step.state && step.state !== "default" ? `${step.screen}:${step.state}` : step.screen;

function visible(tree: Node, id: string): boolean {
  const walk = (node: Node): boolean | undefined => {
    if (node.id === id) return node.hidden !== true;
    if (node.hidden === true) return findNode(node, id) ? false : undefined;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return walk(tree) === true;
}

/** How a step is drawn when deciding which press links show: at a width, with a sample, or
 * as a tree already drawn (so what is checked is what was drawn). */
export type LinkView = {
  readonly width?: number;
  readonly choice?: SampleChoice;
  readonly tree?: Node;
};

/** The links that apply at a step: a state's own links replace Default's for the same layer and trigger.
 * A press link counts only while its layer shows as drawn (a repeat with no rows shows none). */
export function linksAt(file: DesignFile, step: Step, view: LinkView = {}): Link[] {
  const screen = screenById(file, step.screen);
  if (!screen) return [];
  const state = step.state && step.state !== "default" ? step.state : undefined;
  const all = (file.links ?? []).filter((link) => link.from.screen === step.screen);
  const own = all.filter((link) => (link.from.state ?? undefined) === state && state !== undefined);
  const baseAll = all.filter((link) => link.from.state === undefined);
  const baseTrigger = (link: Link) =>
    `${link.from.layer ?? ""}|${link.on ?? "press"}|${link.event ?? ""}`;
  // Multi-choice layers (e.g. segmented tabs with distinct labels per option) override per label;
  // single-link layers override the whole trigger so a state's "Save" cleanly replaces Default's "Continue".
  const baseCounts = new Map<string, number>();
  for (const link of baseAll) {
    const k = baseTrigger(link);
    baseCounts.set(k, (baseCounts.get(k) ?? 0) + 1);
  }
  const keyOf = (link: Link) => {
    const k = baseTrigger(link);
    return (baseCounts.get(k) ?? 0) > 1 && link.label !== undefined ? `${k}|${link.label}` : k;
  };
  const overridden = new Set(own.map(keyOf));
  const base = baseAll.filter((link) => !overridden.has(keyOf(link)));
  const tree =
    view.tree ?? shownAt(file, screen, { state, width: view.width, choice: view.choice });
  return [...own, ...base].filter(
    (link) =>
      link.from.layer === undefined ||
      ((link.on ?? "press") === "press" ? visible(tree, link.from.layer) : true),
  );
}

export type WayOn = {
  readonly press: readonly Link[];
  readonly timers: readonly Link[];
  readonly events: readonly Link[];
};

export function wayOn(file: DesignFile, step: Step): WayOn {
  const links = linksAt(file, step);
  return {
    press: links.filter((link) => (link.on ?? "press") === "press"),
    timers: links
      .filter((link) => link.on === "after")
      .sort((a, b) => (a.after ?? 0) - (b.after ?? 0)),
    events: links.filter((link) => link.on === "event"),
  };
}

export function endsAt(file: DesignFile, step: Step): boolean {
  const screen = screenById(file, step.screen);
  if (!screen) return false;
  if (!step.state || step.state === "default") return screen.ends === true;
  return screen.states?.find((state) => state.id === step.state)?.ends === true;
}

export function startOf(file: DesignFile): Step | undefined {
  if (file.start) return file.start;
  const first = allScreens(file)[0];
  return first && { screen: first.id };
}

export type RouteReport = {
  readonly reached: number;
  readonly steps: number;
  readonly deadEnds: readonly string[];
  readonly unreachable: readonly string[];
  readonly brokenLinks: readonly string[];
};

/** Walk every route from the start (or a given screen). */
export function walkRoutes(file: DesignFile, from?: Step): RouteReport {
  const all: Step[] = allScreens(file).flatMap((screen) => [
    { screen: screen.id },
    ...(screen.states ?? []).map((state) => ({ screen: screen.id, state: state.id })),
  ]);
  const start = from ?? startOf(file);
  const seen = new Set<string>();
  const queue: Step[] = start ? [start] : [];
  const broken: string[] = [];
  while (queue.length) {
    const step = queue.shift() as Step;
    const key = stepKey(step);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const link of linksAt(file, step)) {
      const to = link.to;
      if (to === null || to === "back") continue;
      const target = screenById(file, to.screen);
      if (!target || (to.state && !target.states?.some((state) => state.id === to.state))) {
        broken.push(`${key} → ${to.screen}${to.state ? `:${to.state}` : ""}`);
        continue;
      }
      queue.push(to);
    }
  }
  const deadEnds = all
    .filter(
      (step) => seen.has(stepKey(step)) && !endsAt(file, step) && linksAt(file, step).length === 0,
    )
    .map(stepKey);
  return {
    reached: seen.size,
    steps: all.length,
    deadEnds,
    unreachable: all.filter((step) => !seen.has(stepKey(step))).map(stepKey),
    brokenLinks: broken,
  };
}
