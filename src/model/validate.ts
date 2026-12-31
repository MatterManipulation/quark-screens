// A Screens file read as a whole: its keys, breakpoints, brief, tokens, components, pages
// and screens, links and start, then its checks, data and journeys. Each part's own checks
// live in check-context, field-check, node-check, token-check and screen-check.
import { briefProblem } from "./brief.js";
import {
  type Context,
  maxProblems,
  type Problem,
  record,
  report,
  statesOf,
} from "./check-context.js";
import { checksProblems } from "./check-shape.js";
import { checkComponents } from "./component-check.js";
import { dataProblems } from "./data-check.js";
import { normalizeNode } from "./field-check.js";
import { assetExtensions } from "./files.js";
import { isValidFontFamily, isValidFontStyle, isValidFontWeight } from "./font-meta.js";
import { journeysProblems } from "./journey-ops.js";
import { checkLibraries, libraryBreakpoints } from "./library-check.js";
import {
  effectiveComponents,
  effectiveMotions,
  effectiveTokens,
  tokenProvenance,
} from "./library-view.js";
import { checkMotionsInto } from "./motions.js";
import { checkNode, checkState } from "./node-check.js";
import { type Once, remembering } from "./passed.js";
import { checkLinks, checkPages } from "./screen-check.js";
import { aliasProblem, checkTokens } from "./token-check.js";
import { tokenPath } from "./tokens.js";
import type { DesignFile, Link, Node, NodeDelta } from "./types.js";
import { underProblems } from "./under.js";
import { checkBreakpoints } from "./width-check.js";

export {
  aliases,
  checkField,
  idPattern,
  isColorLiteral,
  normalizeNode,
  tokenNamePattern,
} from "./field-check.js";
export { checkTree, collectIds } from "./node-check.js";
export { aliasProblem, tokenValueProblem } from "./token-check.js";
export type { Problem };

export type ReadResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problems: readonly Problem[] };

const passed = new WeakSet<DesignFile>();
/** Whether this very object is a design `checkFile` answered. */
export const passedCheck = (doc: DesignFile) => passed.has(doc);

const fileKeys =
  "format pages tokens links start assets components motions journeys data checks brief breakpoints libraries";

export function checkFile(
  value: unknown,
  options: { readonly icon?: (name: string) => boolean } = {},
): ReadResult<DesignFile> {
  const context: Context = { problems: [], icon: options.icon };
  if (!record(value) || value.format !== 2)
    return { ok: false, problems: [{ at: "file", message: "Give a Screens file with format 2." }] };
  const extra = Object.keys(value).find((key) => !fileKeys.split(" ").includes(key));
  if (extra) report(context, "file", `${extra} isn't part of a Screens file.`);
  const breakpoints = checkBreakpoints(value.breakpoints, (at, message) =>
    report(context, at, message),
  );
  const brief = value.brief === undefined ? undefined : briefProblem(value.brief);
  if (brief) report(context, "brief", brief);
  const tokensOk = checkTokens(context, value.tokens);
  const assets = record(value.assets) ? value.assets : {};
  const libraries = checkLibraries(context, value.libraries, assets);
  // Library tokens sit beneath the file's own, one namespace: aliases resolve across both.
  const linked = {
    libraries,
    ...(record(value.components) && { components: value.components }),
    motions: record(value.motions) ? value.motions : {},
  };
  const asFile = tokensOk ? ({ ...linked, tokens: value.tokens } as DesignFile) : undefined;
  const tokens = asFile && effectiveTokens(asFile);
  if (tokens)
    for (const name of Object.keys(tokens.set)) {
      const problem = aliasProblem(tokens, name);
      if (!problem) continue;
      const from = asFile && tokenProvenance(asFile, name);
      report(
        context,
        from?.kind === "library" ? `libraries/${from.kit}/tokens/${name}` : `tokens/${name}`,
        problem,
      );
    }
  if (value.assets !== undefined) {
    if (!record(value.assets)) report(context, "assets", "assets: give an object of assets.");
    else {
      for (const [assetId, entry] of Object.entries(value.assets)) {
        if (
          !record(entry) ||
          typeof entry.name !== "string" ||
          typeof entry.type !== "string" ||
          !Object.hasOwn(assetExtensions, entry.type)
        ) {
          report(context, `assets/${assetId}`, "type: give a valid asset name and type.");
          continue;
        }
        if (entry.type === "font/woff2") {
          if (entry.family !== undefined && !isValidFontFamily(entry.family))
            report(context, `assets/${assetId}`, "family: use letters, digits, spaces or -.");
          if (entry.style !== undefined && !isValidFontStyle(entry.style))
            report(context, `assets/${assetId}`, 'style: use "normal" or "italic".');
          if (entry.weight !== undefined && !isValidFontWeight(entry.weight))
            report(context, `assets/${assetId}`, 'weight: give 100–1000 or "min max".');
        }
      }
    }
  }
  checkMotionsInto(value.motions, (at, message) => report(context, at, message), tokens);
  // Linked components and motions draw as `<kit>.<id>` beside the file's own.
  const components = effectiveComponents(linked as DesignFile) ?? {};
  const motions = effectiveMotions(linked as DesignFile) ?? {};
  const known: Context = { ...context, tokens, assets, components, motions, breakpoints };
  // A library's width changes name its own breakpoints; they draw where the file has them.
  const kitWidths =
    libraries && new Set([...(breakpoints ?? []), ...libraryBreakpoints(libraries)]);
  // A shared part with a problem of its own vouches for nothing: then every part is checked.
  const sound = context.problems.length === 0;
  const once = (ctx: Context) =>
    sound ? remembering(ctx) : (((_part, _as, check) => check(ctx)) satisfies Once);
  const checkWith = (ctx: Context, set: unknown, prefix = "") => {
    const each = once({ ...ctx, siblings: record(set) ? set : {} });
    checkComponents(
      set,
      (at, message) => report(context, `${prefix}${at}`, message),
      (component, where, check) =>
        each(component, `${prefix}${where}`, (own) =>
          check(
            {
              tree: (root, at) => {
                const ahead = own.problems.length;
                checkNode(own, normalizeNode(root), `${prefix}${at}`, new Set<string>(), 1);
                return own.problems.length === ahead;
              },
              state: (root, delta, at) => checkState(own, root, delta, `${prefix}${at}`),
              report: (at, message) => report(own, `${prefix}${at}`, message),
              ...(own.icon && { icon: own.icon }),
              ...(own.motions && { motions: own.motions }),
            },
            own.siblings ?? {},
          ),
        ),
    );
  };
  const checkAll = (ctx: Context) => {
    if (value.components !== undefined) checkWith(ctx, value.components);
    for (const [kit, library] of Object.entries(libraries ?? {}))
      if (library.components)
        checkWith({ ...ctx, breakpoints: kitWidths }, library.components, `libraries/${kit}/`);
  };
  const clean = context.problems.length;
  checkAll(known);
  const componentsOk = context.problems.length === clean;
  // Once components hold together, the instances inside them are checked against each other.
  if (componentsOk) checkAll({ ...known, componentsOk });
  const screens = checkPages(context, value.pages, once({ ...known, componentsOk }));
  checkLinks(context, value.links, screens);
  for (const problem of underProblems(screens)) report(context, problem.at, problem.message);
  if (value.start !== undefined) {
    const start = value.start;
    if (!record(start) || typeof start.screen !== "string" || !screens.has(start.screen))
      report(context, "start", "start: name a screen of this file.");
    else if (
      start.state !== undefined &&
      !statesOf(screens.get(start.screen)).some((state) => state.id === start.state)
    )
      report(context, "start", `start.state: ${String(start.state)} isn't a state of that screen.`);
  }
  if (context.problems.length) return { ok: false, problems: context.problems };
  const file = normalizeFile(value as unknown as DesignFile);
  const late = [
    ...checksProblems(file.checks),
    ...dataProblems(file),
    ...journeysProblems(file.journeys),
  ].slice(0, maxProblems);
  if (late.length) return { ok: false, problems: late };
  passed.add(file);
  return { ok: true, value: file };
}

function normalizeFile(file: DesignFile): DesignFile {
  let changed = false;
  const pages = file.pages.map((page) => {
    const screens = page.screens.map((screen) => {
      const root = normalizeNode(screen.root) as Node;
      if (root === screen.root) return screen;
      changed = true;
      return { ...screen, root };
    });
    return screens.some((s, i) => s !== page.screens[i]) ? { ...page, screens } : page;
  });
  return changed ? { ...file, pages } : file;
}

export type { Link, NodeDelta };
export { tokenPath };
