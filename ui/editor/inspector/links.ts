// A layer's links as the window edits them: which apply to the state on show (the
// model's rule in routes.ts: a state's own link replaces Default's for the same trigger),
// their plain words, and the ops that add, change or remove one there.
import { allScreens, type Op, screenById } from "../../../src/model/edit.js";
import type { DesignFile, Link, Transition, Trigger } from "../../../src/model/types.js";

export type LinkRow = {
  readonly link: Link;
  /** Set in Default and shown in a state that doesn't replace it. */
  readonly inherited: boolean;
  /** The state's own link that stands in for one Default sets. */
  readonly replacesDefault: boolean;
};

export type LinkChange = {
  readonly on?: Trigger;
  readonly after?: number;
  readonly event?: string;
  readonly to?: Link["to"];
  readonly transition?: Transition | null;
};

const triggerRank: Record<Trigger, number> = { press: 0, after: 1, event: 2 };
const baseTriggerOf = (link: Link) => `${link.on ?? "press"}|${link.event ?? ""}`;
const triggerOf = (link: Link, multiLabel = false) =>
  multiLabel && link.label !== undefined
    ? `${baseTriggerOf(link)}|${link.label}`
    : baseTriggerOf(link);
const stateOf = (state: string | undefined) => (state && state !== "default" ? state : undefined);

/** The links that start at this layer where `state` is shown, press first, then timers, then events. */
export function layerLinks(
  doc: DesignFile,
  screen: string,
  state: string | undefined,
  layer: string,
): LinkRow[] {
  const shown = stateOf(state);
  const all = (doc.links ?? []).filter(
    (link) => link.from.screen === screen && link.from.layer === layer,
  );
  const base = all.filter((link) => link.from.state === undefined);
  const own = shown ? all.filter((link) => link.from.state === shown) : base;
  const baseCounts = new Map<string, number>();
  for (const link of base) {
    const k = baseTriggerOf(link);
    baseCounts.set(k, (baseCounts.get(k) ?? 0) + 1);
  }
  const key = (link: Link) => triggerOf(link, (baseCounts.get(baseTriggerOf(link)) ?? 0) > 1);
  const ownTriggers = new Set(own.map(key));
  const baseTriggers = new Set(base.map(key));
  const rows: LinkRow[] = shown
    ? [
        ...base
          .filter((link) => !ownTriggers.has(key(link)))
          .map((link) => ({ link, inherited: true, replacesDefault: false })),
        ...own.map((link) => ({
          link,
          inherited: false,
          replacesDefault: baseTriggers.has(key(link)),
        })),
      ]
    : own.map((link) => ({ link, inherited: false, replacesDefault: false }));
  const order = (row: LinkRow) => triggerRank[row.link.on ?? "press"];
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => order(a.row) - order(b.row) || a.index - b.index)
    .map(({ row }) => row);
}

/** "1 s", "1.5 s", "0.25 s". */
export function secondsWords(ms: number): string {
  return `${Math.round(ms / 10) / 100} s`;
}

export function triggerWords(link: Pick<Link, "on" | "after" | "event">): string {
  const on = link.on ?? "press";
  if (on === "after") return `After ${secondsWords(link.after ?? 0)}`;
  if (on === "event") return `On ${link.event ?? "an event"}`;
  return "On press";
}

export function destinationWords(doc: DesignFile, to: Link["to"]): string {
  if (to === null) return "Finish";
  if (to === "back") return "Back";
  const screen = screenById(doc, to.screen);
  if (!screen) return "A missing screen";
  if (!to.state) return screen.name;
  const state = screen.states?.find((item) => item.id === to.state);
  return `${screen.name} · ${state?.name ?? "a missing state"}`;
}

/** A link in the words a person reads it: "On press → Scanner · Found". */
export function describeLink(doc: DesignFile, link: Link): string {
  return `${triggerWords(link)} → ${destinationWords(doc, link.to)}`;
}

// Destinations as one menu value each; screen IDs never start with "@".
const BACK = "@back";
const FINISH = "@finish";

export function destinationValue(to: Link["to"]): string {
  if (to === null) return FINISH;
  if (to === "back") return BACK;
  return to.state ? `${to.screen}/${to.state}` : to.screen;
}

export function destinationOf(value: string): Link["to"] {
  if (value === FINISH) return null;
  if (value === BACK) return "back";
  const [screen = "", state] = value.split("/");
  return state ? { screen, state } : { screen };
}

export type DestinationOption = {
  readonly value: string;
  readonly label: string;
  readonly group?: string;
};

/** Every screen and state of the file (links cross pages), then Back and Finish. */
export function destinationOptions(doc: DesignFile): DestinationOption[] {
  const paged = doc.pages.length > 1;
  const screens = doc.pages.flatMap((page) =>
    page.screens.flatMap((screen) => [
      {
        value: screen.id,
        label: screen.name,
        ...(paged && { group: page.name }),
      },
      ...(screen.states ?? []).map((state) => ({
        value: `${screen.id}/${state.id}`,
        label: `${screen.name} · ${state.name}`,
        ...(paged && { group: page.name }),
      })),
    ]),
  );
  return [
    ...screens,
    { value: BACK, label: "Back", group: "Way out" },
    { value: FINISH, label: "Finish", group: "Way out" },
  ];
}

/** Where a new link goes first: the next screen in the file, else the one before, else back. */
export function firstDestination(doc: DesignFile, screen: string): Link["to"] {
  const all = allScreens(doc);
  const at = all.findIndex((item) => item.id === screen);
  const next = all[at + 1] ?? all[at - 1];
  return next && next.id !== screen ? { screen: next.id } : "back";
}

/** An event name the layer doesn't use yet: "Event", "Event 2", … */
function freeEventName(rows: readonly LinkRow[]): string {
  const taken = new Set(rows.map((row) => row.link.event));
  let name = "Event";
  for (let n = 2; taken.has(name); n++) name = `Event ${n}`;
  return name;
}

/** The triggers a new link can take here: one press and one timer per layer, events by name. */
export function freeTriggers(rows: readonly LinkRow[]): Trigger[] {
  const used = new Set(rows.map((row) => row.link.on ?? "press"));
  return (["press", "after", "event"] as const).filter((on) => on === "event" || !used.has(on));
}

export const defaultAfter = 1000;

/** Whether the model's `unlink` op takes `link` (an unset event or label matches any). */
function unlinkTakes(op: Extract<Op, { op: "unlink" }>, link: Link): boolean {
  return (
    link.from.screen === op.from.screen &&
    (link.from.state ?? "") === (op.from.state ?? "") &&
    (op.from.layer === undefined || link.from.layer === op.from.layer) &&
    (op.on === undefined || (link.on ?? "press") === op.on) &&
    (op.event === undefined || link.event === op.event) &&
    (op.label === undefined || link.label === op.label)
  );
}

/**
 * Exactly this link goes. The op can't say "no label", so links it would take beside this
 * one (the same trigger with a label) are put back in the same batch.
 */
function unlinkOps(doc: DesignFile, link: Link): Op[] {
  const op: Extract<Op, { op: "unlink" }> = {
    op: "unlink",
    from: link.from,
    on: link.on ?? "press",
    ...(link.event !== undefined && { event: link.event }),
    ...(link.label !== undefined && { label: link.label }),
  };
  const kept = (doc.links ?? []).filter((item) => item !== link && unlinkTakes(op, item));
  return [op, ...kept.map(linkOp)];
}

function linkOp(link: Link): Op {
  return { op: "link", ...link };
}

function withTrigger(link: Link, on: Trigger, event: string): Link {
  const { on: _on, after: _after, event: _event, ...rest } = link;
  if (on === "after") return { ...rest, on, after: link.after ?? defaultAfter };
  if (on === "event") return { ...rest, on, event: link.event ?? event };
  return { ...rest, on };
}

/** A new link from the layer, in the state on show (a state's link is its own). */
export function addLinkOps(
  doc: DesignFile,
  at: { readonly screen: string; readonly state: string | undefined; readonly layer: string },
  on: Trigger,
): Op[] {
  const rows = layerLinks(doc, at.screen, at.state, at.layer);
  const state = stateOf(at.state);
  const link: Link = withTrigger(
    {
      from: { screen: at.screen, ...(state && { state }), layer: at.layer },
      to: firstDestination(doc, at.screen),
    },
    on,
    freeEventName(rows),
  );
  return [linkOp(link)];
}

/**
 * The ops that change one link where `state` is shown. A link of the state's own (or any
 * link while Default shows) is replaced; one inherited from Default becomes the state's own,
 * which the model lets stand in for Default's only with the same trigger, so an inherited
 * link keeps its trigger (undefined asks for another).
 */
export function changeLinkOps(
  doc: DesignFile,
  row: LinkRow,
  state: string | undefined,
  change: LinkChange,
): Op[] | undefined {
  const old = row.link;
  const at = { screen: old.from.screen, state, layer: old.from.layer ?? "" };
  const rows = layerLinks(doc, at.screen, at.state, at.layer);
  let next: Link = change.on ? withTrigger(old, change.on, freeEventName(rows)) : old;
  if (change.after !== undefined) next = { ...next, after: change.after };
  if (change.event !== undefined) next = { ...next, event: change.event };
  if (change.to !== undefined) next = { ...next, to: change.to };
  if (change.transition !== undefined) {
    if (change.transition === null) {
      const { transition: _drop, ...rest } = next;
      next = rest;
    } else next = { ...next, transition: change.transition };
  }
  const sameTrigger = triggerOf(next) === triggerOf(old);
  if (row.inherited) {
    const shown = stateOf(state);
    if (!shown || !sameTrigger) return undefined;
    return [linkOp({ ...next, from: { ...old.from, state: shown } })];
  }
  return sameTrigger ? [linkOp(next)] : [...unlinkOps(doc, old), linkOp(next)];
}

/** Removing is for a link the state shown owns; Default's shows again where it stood in. */
export function removeLinkOps(doc: DesignFile, row: LinkRow): Op[] | undefined {
  return row.inherited ? undefined : unlinkOps(doc, row.link);
}
