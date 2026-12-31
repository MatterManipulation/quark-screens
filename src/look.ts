// What `look` draws: the cases (state × mode) of one screen, or of one component alone,
// and the file subset the window needs to draw them. Pure, so it is tested without a window.
import { componentSheet, sheetInner, sheetLayer, sheetOuter } from "./model/component-look.js";
import { allScreens, screenById } from "./model/edit.js";
import { refPin } from "./model/states.js";
import type { DesignFile, Screen } from "./model/types.js";
import { screensBeneath } from "./model/under.js";
import type { PictureCase, PictureReport } from "./pictures.js";

/** Cases one picture holds at most. */
export const maxCases = 24;

export type LookInput = {
  readonly screen?: string;
  readonly component?: string;
  readonly state?: string;
  readonly mode?: string;
  /** px, a breakpoint's name, or all of the screen's widths. */
  readonly width?: number | string;
  readonly layer?: string;
  readonly against?: boolean;
};

export type LookPlan =
  | { readonly gone: "screen"; readonly name: string }
  | { readonly gone: "state"; readonly name: string }
  | { readonly gone: "component"; readonly name: string }
  | { readonly gone: "width"; readonly name: string }
  | {
      readonly gone?: undefined;
      readonly file: DesignFile;
      readonly cases: readonly PictureCase[];
      /** Cases asked against a reference that have none. */
      readonly unmatched: readonly string[];
      readonly cut: boolean;
      /** The layer the picture crops to. */
      readonly layer?: string;
      readonly component?: string;
      /** A component's root layer, which its sheet draws as the instance. */
      readonly root?: string;
    };

type Target =
  | { readonly gone: "screen" | "component"; readonly name: string }
  | {
      readonly gone?: undefined;
      readonly screen: Screen;
      readonly find: Finder;
      readonly root?: string;
    };
type Finder = (name: string) => string | undefined;

function target(doc: DesignFile, input: LookInput): Target {
  if (input.component !== undefined) {
    const width = typeof input.width === "number" ? input.width : undefined;
    const sheet = componentSheet(doc, input.component, width);
    if (!sheet) return { gone: "component", name: input.component };
    return { screen: sheet.screen, find: sheet.find, root: sheet.root };
  }
  const id = input.screen ?? doc.start?.screen ?? allScreens(doc)[0]?.id ?? "";
  const screen = screenById(doc, id);
  if (!screen) return { gone: "screen", name: id };
  const find = (name: string) =>
    name === "default" || screen.states?.some((item) => item.id === name) ? name : undefined;
  return { screen, find };
}

export function lookPlan(doc: DesignFile, input: LookInput): LookPlan {
  const found = target(doc, input);
  if (found.gone !== undefined) return { gone: found.gone, name: found.name };
  const screen: Screen = found.screen;
  const asked = input.state ?? "default";
  const one = asked === "all" ? undefined : found.find(asked);
  if (asked !== "all" && one === undefined) return { gone: "state", name: asked };
  const states =
    asked === "all" ? ["default", ...(screen.states ?? []).map((item) => item.id)] : [one ?? ""];
  const modes =
    input.mode === "all"
      ? screen.mode
        ? [screen.mode]
        : doc.tokens.modes
      : [input.mode ?? screen.mode ?? doc.tokens.modes[0] ?? "light"];
  // A component's sheet is already as wide as asked.
  const widths = input.component === undefined ? lookWidths(doc, screen, input.width) : [undefined];
  if (!widths) return { gone: "width", name: String(input.width) };
  // A component alone has no reference pictures; against is a screen's, at its own width.
  const against = input.against === true && input.component === undefined;
  const all = states.flatMap((item) =>
    modes.flatMap((mode) =>
      widths.map((width): PictureCase => {
        const state = item !== "default" ? item : undefined;
        const own = width === undefined || width === screen.w;
        const pin = against && own ? refPin(screen, state, mode) : undefined;
        const ref = pin?.asset;
        // What was declared about this picture: kept by the key it is pinned by.
        const declared = pin && screen.refNotes?.[pin.key];
        return {
          screen: screen.id,
          ...(state && { state }),
          mode,
          ...(width && { width }),
          ...(ref && { ref }),
          ...(declared && { declared }),
        };
      }),
    ),
  );
  const cases = all.slice(0, maxCases);
  return {
    file: {
      ...doc,
      // With the screens drawn beneath it (`under`), so a sheet shows over its page.
      pages: [{ id: "look", name: "look", screens: [screen, ...screensBeneath(doc, screen)] }],
      links: (doc.links ?? []).filter((link) => link.from.screen === screen.id),
    },
    cases,
    unmatched: against
      ? cases
          .filter((item) => !item.ref && (item.width === undefined || item.width === screen.w))
          .map((item) => `${item.state ?? "default"}/${item.mode}`)
      : [],
    cut: cases.length < all.length,
    ...(input.component !== undefined
      ? {
          component: input.component,
          ...(found.root !== undefined && { root: found.root }),
          layer: input.layer === undefined ? sheetLayer : sheetInner(input.layer, found.root),
        }
      : input.layer !== undefined && { layer: input.layer }),
  };
}

/** The widths a look draws: one width, a breakpoint, or all the screen's widths. */
export function lookWidths(
  file: DesignFile,
  screen: { readonly w: number; readonly widths?: readonly number[] },
  width: number | string | undefined,
): readonly (number | undefined)[] | undefined {
  if (width === undefined) return [undefined];
  if (typeof width === "number") return [width];
  if (width === "all") {
    const named = Object.values(file.breakpoints ?? {}).filter((w) => w > screen.w);
    const own = screen.widths?.length ? screen.widths : [screen.w, ...named];
    return [...new Set([screen.w, ...own])].sort((a, b) => a - b);
  }
  const named = file.breakpoints?.[width];
  return named === undefined ? undefined : [named];
}

/** A component's box lines by the IDs its own layers have (its `root` for the whole of it),
 * so one can be sent back as `layer`; the sheet's own layers are left out. */
export function componentBoxes(report: PictureReport, root?: string): PictureReport {
  const named = (line: string) => {
    const at = line.indexOf(" ");
    const id = sheetOuter(line.slice(0, at), root);
    return id === undefined ? [] : [`${id}${line.slice(at)}`];
  };
  return {
    ...report,
    cases: (report.cases ?? []).map((item) =>
      item.boxes ? { ...item, boxes: item.boxes.flatMap(named) } : item,
    ),
  };
}

type Case = Omit<NonNullable<PictureReport["cases"]>[number], "uncropped" | "boxes">;
type ComponentCase = Omit<Case, "screen" | "size"> & { readonly component: string };

/** A component's cases name the component, not the stand-in screen that drew it, whose
 * size isn't the component's. */
export function lookCases(
  report: PictureReport,
  component?: string,
): readonly (Case | ComponentCase)[] {
  const cases = (report.cases ?? []).map(
    ({ uncropped: _uncropped, boxes: _boxes, ...rest }) => rest,
  );
  if (component === undefined) return cases;
  return cases.map(({ screen: _screen, size: _size, ...rest }) => ({ component, ...rest }));
}

const caseName = (item: Case, several: boolean) =>
  [
    `${item.screen}${item.state ? `:${item.state}` : ""}`,
    item.mode,
    ...(several ? [item.size] : []),
  ].join(" ");

/**
 * A look in words when nothing was compared: each case by name, in the picture's order, what
 * they share said once, and each problem with the cases that have it.
 */
export function lookWords(report: PictureReport) {
  const cases = report.cases ?? [];
  const sizes = new Set(cases.map((item) => item.size));
  const several = sizes.size > 1;
  const problems = new Map<string, string[]>();
  for (const item of cases)
    for (const problem of item.problems ?? []) {
      const key = `${item.screen}\n${problem}`;
      problems.set(key, [...(problems.get(key) ?? []), caseName(item, several)]);
    }
  return {
    cases: cases.map((item) => caseName(item, several)),
    ...(!several && cases[0] && { size: cases[0].size }),
    fonts: [...new Set(cases.flatMap((item) => item.fonts ?? []))],
    problems: problems.size
      ? [...problems].map(
          ([key, where]) => `${key.slice(key.indexOf("\n") + 1)} (${where.join(", ")})`,
        )
      : "none measured",
  };
}
