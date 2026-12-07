// A Screens file read as a whole: its keys, breakpoints, brief, tokens, components, pages
// and screens, links and start, then its checks, data and journeys. Each part's own checks
// live in check-context, field-check, node-check, token-check and screen-check.
import { briefProblem } from "./brief.js";
import { type Context, maxProblems, type Problem, record, report } from "./check-context.js";
import { checksProblems } from "./check-shape.js";
import { checkComponents } from "./component-check.js";
import { dataProblems } from "./data-check.js";
import { normalizeNode } from "./field-check.js";
import { assetExtensions } from "./files.js";
import { isValidFontFamily, isValidFontStyle, isValidFontWeight } from "./font-meta.js";
import { journeysProblems } from "./journey-ops.js";
import { checkNode, checkState } from "./node-check.js";
import { checkLinks, checkPages } from "./screen-check.js";
import { aliasProblem, checkTokens } from "./token-check.js";
import { tokenPath } from "./tokens.js";
import type { DesignFile, Link, Node, NodeDelta, Tokens } from "./types.js";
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

const fileKeys =
  "format pages tokens links start assets components journeys data checks brief breakpoints";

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
  const tokens = tokensOk ? (value.tokens as Tokens) : undefined;
  if (tokens)
    for (const name of Object.keys(tokens.set)) {
      const problem = aliasProblem(tokens, name);
      if (problem) report(context, `tokens/${name}`, problem);
    }
  const assets = record(value.assets) ? value.assets : {};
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
  const components = record(value.components) ? value.components : {};
  const known: Context = { ...context, tokens, assets, components, breakpoints };
  const checkWith = (ctx: Context) =>
    checkComponents(value.components, {
      tree: (root, at) => {
        const ahead = context.problems.length;
        checkNode(ctx, normalizeNode(root), at, new Set<string>(), 1);
        return context.problems.length === ahead;
      },
      state: (root, delta, at) => checkState(ctx, root, delta, at),
      report: (at, message) => report(context, at, message),
      ...(options.icon && { icon: options.icon }),
    });
  const clean = context.problems.length;
  if (value.components !== undefined) checkWith(known);
  const full: Context = { ...known, componentsOk: context.problems.length === clean };
  // Once components hold together, the instances inside them are checked against each other.
  if (value.components !== undefined && full.componentsOk) checkWith(full);
  const screens = checkPages(context, full, value.pages, { assets, components, tokens });
  checkLinks(context, value.links, screens);
  for (const problem of underProblems(screens)) report(context, problem.at, problem.message);
  if (value.start !== undefined) {
    const start = value.start;
    if (!record(start) || typeof start.screen !== "string" || !screens.has(start.screen))
      report(context, "start", "start: name a screen of this file.");
    else if (
      start.state !== undefined &&
      !screens.get(start.screen)?.states?.some((state) => state.id === start.state)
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
  return late.length ? { ok: false, problems: late } : { ok: true, value: file };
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
