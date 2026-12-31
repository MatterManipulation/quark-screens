// A file's pages and screens (names, sizes, root tree, pictures, widths and states) and
// the links between its screens.
import { type Context, record, report } from "./check-context.js";
import { drawnProblem } from "./component-check.js";
import { idPattern, normalizeNode } from "./field-check.js";
import { checkNode, checkState } from "./node-check.js";
import { checkOnce } from "./passed.js";
import { checkRefNotes } from "./ref-notes-check.js";
import {
  limits,
  type Node,
  outcomeKinds,
  type Screen,
  type Tokens,
  transitions,
  triggers,
} from "./types.js";
import { checkScreenWidths, checkStateKeyboard } from "./width-check.js";

type FileParts = {
  readonly assets: Record<string, unknown>;
  readonly components: Record<string, unknown>;
  readonly tokens: Tokens | undefined;
  /** The file's own objects behind these and `full`: a screen that passed against them passes. */
  readonly against: readonly unknown[];
};

/** Each page and its screens; answers the screens that read, by ID, for the links. */
export function checkPages(
  context: Context,
  full: Context,
  pages: unknown,
  parts: FileParts,
): Map<string, Screen> {
  if (!Array.isArray(pages) || !pages.length || pages.length > limits.pages)
    report(context, "pages", `pages: give 1 to ${limits.pages} pages.`);
  const screens = new Map<string, Screen>();
  const pageIds = new Set<string>();
  let count = 0;
  for (const page of Array.isArray(pages) ? pages : []) {
    if (
      !record(page) ||
      typeof page.id !== "string" ||
      !idPattern.test(page.id) ||
      pageIds.has(page.id)
    ) {
      report(context, "pages", "Give each page a unique id and a name.");
      continue;
    }
    pageIds.add(page.id);
    if (typeof page.name !== "string" || !page.name.trim() || [...page.name].length > limits.name)
      report(context, `pages/${page.id}`, "name: give a page name of up to 120 characters.");
    if (!Array.isArray(page.screens)) {
      report(context, `pages/${page.id}`, "screens: give an array.");
      continue;
    }
    for (const screen of page.screens) {
      count++;
      if (count > limits.screens) {
        report(context, `pages/${page.id}`, `A file holds up to ${limits.screens} screens.`);
        break;
      }
      if (!record(screen) || typeof screen.id !== "string" || !idPattern.test(screen.id)) {
        report(context, `pages/${page.id}`, "Give each screen an id of letters, digits, - or _.");
        continue;
      }
      const at = `screens/${screen.id}`;
      if (screens.has(screen.id)) report(context, at, `id: ${screen.id} names two screens.`);
      checkOnce(context, screen, parts.against, () =>
        checkScreen(context, full, screen, at, parts),
      );
      screens.set(screen.id, screen as unknown as Screen);
    }
  }
  return screens;
}

/** One screen's own checks: its name, size, tree, pictures, widths and states. */
function checkScreen(
  context: Context,
  full: Context,
  screen: Record<string, unknown>,
  at: string,
  { assets, components, tokens }: FileParts,
) {
  if (
    typeof screen.name !== "string" ||
    !screen.name.trim() ||
    [...screen.name].length > limits.name
  )
    report(context, at, "name: give a screen name of up to 120 characters.");
  const widthOk = (n: unknown) =>
    Number.isInteger(n) && (n as number) >= 120 && (n as number) <= limits.device;
  const heightOk = (n: unknown) =>
    Number.isInteger(n) && (n as number) >= 120 && (n as number) <= limits.screenHeight;
  if (!widthOk(screen.w)) report(context, at, "w: give the device width in px, 120 to 4000.");
  if (screen.h !== "hug" && !heightOk(screen.h))
    report(
      context,
      at,
      `h: give the device height in px, 120 to ${limits.screenHeight}, or "hug".`,
    );
  for (const axis of ["x", "y"] as const)
    if (!(Number.isInteger(screen[axis]) && Math.abs(screen[axis] as number) <= limits.position))
      report(context, at, `${axis}: give a whole number of px on the board.`);
  const root = normalizeNode(screen.root);
  const before = context.problems.length;
  checkNode(full, root, at, new Set<string>(), 1);
  const rootOk = context.problems.length === before;
  const heavy = rootOk && full.componentsOk && drawnProblem(root as Node, components);
  if (heavy) report(context, at, heavy);
  if (record(root) && root.type !== "frame")
    report(context, at, "root: a screen's root is a frame.");
  if (screen.mode !== undefined && !(tokens?.modes.includes(String(screen.mode)) ?? false))
    report(context, at, `mode: ${String(screen.mode)} isn't one of the file's modes.`);
  if (screen.ref !== undefined) {
    const refId = String(screen.ref);
    if (!Object.hasOwn(assets, refId)) report(context, at, "ref: that picture isn't in the file.");
    else if ((assets[refId] as { readonly type?: unknown } | undefined)?.type === "font/woff2")
      report(context, at, "ref: that asset is a font, not a picture.");
  }
  checkPictures(context, at, screen, assets, tokens?.modes ?? []);
  checkRefNotes(context, at, screen, tokens?.modes ?? []);
  checkScreenWidths(screen, (message) => report(context, at, message));
  const states = screen.states;
  if (states !== undefined) {
    if (!Array.isArray(states) || states.length > limits.states)
      report(context, at, `states: give up to ${limits.states} states.`);
    else {
      const stateIds = new Set<string>();
      for (const state of states) {
        if (
          !record(state) ||
          typeof state.id !== "string" ||
          !idPattern.test(state.id) ||
          stateIds.has(state.id) ||
          state.id === "default"
        ) {
          report(context, at, "Give each state a unique id (not default) and a name.");
          continue;
        }
        stateIds.add(state.id);
        if (typeof state.name !== "string" || !state.name.trim())
          report(context, `${at}/${state.id}`, "name: give the state a name.");
        if (rootOk) checkState(full, root as Node, state.delta, `${at}/${state.id}`);
        if (rootOk && state.keyboard !== undefined)
          checkStateKeyboard(root as Node, state, (message) =>
            report(context, `${at}/${state.id}`, message),
          );
      }
    }
  }
}

export function checkLinks(context: Context, links: unknown, screens: Map<string, Screen>) {
  if (links === undefined) return;
  if (!Array.isArray(links) || links.length > limits.links)
    report(context, "links", `links: give up to ${limits.links} links.`);
  else for (const [index, link] of links.entries()) checkLink(context, link, index, screens);
}

function checkLink(context: Context, link: unknown, index: number, screens: Map<string, Screen>) {
  const at = `links/${index}`;
  if (!record(link) || !record(link.from))
    return report(context, at, "Give from: { screen, layer? } and to.");
  const from = link.from;
  const screen = typeof from.screen === "string" ? screens.get(from.screen) : undefined;
  if (!screen) return report(context, at, `from.screen: ${String(from.screen)} isn't in the file.`);
  if (from.state !== undefined && !screen.states?.some((state) => state.id === from.state))
    report(context, at, `from.state: ${String(from.state)} isn't a state of ${screen.name}.`);
  const on = link.on ?? "press";
  if (!(triggers as readonly unknown[]).includes(on))
    report(context, at, `on: use ${triggers.join(", ")}.`);
  if (from.on !== undefined || from.event !== undefined || from.after !== undefined)
    report(
      context,
      at,
      'on, after and event sit beside from, not in it: {"op":"link","from":{"screen":"x"},"on":"event","event":"Code read","to":{"screen":"y"}}.',
    );
  else if (on === "press" && typeof from.layer !== "string")
    report(context, at, "from.layer: a press link starts at a layer.");
  if (
    on === "after" &&
    !(
      Number.isInteger(link.after) &&
      (link.after as number) >= 0 &&
      (link.after as number) <= 600_000
    )
  )
    report(context, at, "after: give milliseconds, 0 to 600000.");
  if (
    on === "event" &&
    !(typeof link.event === "string" && link.event.trim() && [...link.event].length <= 60)
  )
    report(context, at, "event: name the outside event, like Code read.");
  if (link.kind !== undefined && !(outcomeKinds as readonly unknown[]).includes(link.kind))
    report(context, at, `kind: use ${outcomeKinds.join(", ")}.`);
  if (
    link.transition !== undefined &&
    !(transitions as readonly unknown[]).includes(link.transition)
  )
    report(context, at, `transition: use ${transitions.join(", ")}.`);
  if (link.label !== undefined && !(typeof link.label === "string" && [...link.label].length <= 80))
    report(context, at, "label: up to 80 characters.");
  const to = link.to;
  if (to === null || to === "back") return;
  if (!record(to) || typeof to.screen !== "string")
    return report(context, at, `to: give { screen, state? }, "back" or null to finish.`);
  const target = screens.get(to.screen);
  if (!target) return report(context, at, `to.screen: ${to.screen} isn't in the file.`);
  if (to.state !== undefined && !target.states?.some((state) => state.id === to.state))
    report(context, at, `to.state: ${String(to.state)} isn't a state of ${target.name}.`);
}

function checkPictures(
  context: Context,
  at: string,
  screen: Record<string, unknown>,
  assets: Record<string, unknown>,
  modes: readonly string[],
) {
  const refs = screen.refs;
  if (refs === undefined) return;
  if (!record(refs) || Object.keys(refs).length > limits.states * limits.modes)
    return report(context, at, 'refs: give pictures by "state" or "state/mode".');
  const states = new Set([
    "default",
    ...(Array.isArray(screen.states)
      ? screen.states.map((state) => (record(state) ? String(state.id) : ""))
      : []),
  ]);
  for (const [key, asset] of Object.entries(refs)) {
    const [state = "", mode, extra] = key.split("/");
    if (extra !== undefined || !states.has(state) || (mode !== undefined && !modes.includes(mode)))
      report(
        context,
        at,
        `refs: ${key} isn't "state" or "state/mode" of this screen (modes: ${modes.join(", ")}).`,
      );
    else if (typeof asset !== "string" || !Object.hasOwn(assets, asset))
      report(context, at, `refs: the picture for ${key} isn't in the file.`);
    else if ((assets[asset] as { readonly type?: unknown } | undefined)?.type === "font/woff2")
      report(context, at, `refs: the asset for ${key} is a font, not a picture.`);
  }
}
