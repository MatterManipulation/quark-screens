// What `look` draws: the cases (state × mode) of one screen, or of one component alone,
// and the file subset the window needs to draw them. Pure, so it is tested without a window.
import { answerBudget, fitting, sizeOf } from "./answer-budget.js";
import { componentSheet, sheetInner, sheetLayer, sheetOuter } from "./model/component-look.js";
import { allScreens, screenById } from "./model/edit.js";
import { refPin } from "./model/states.js";
import type { DesignFile, Screen } from "./model/types.js";
import { screensBeneath } from "./model/under.js";
import type { PictureCase, PictureReport } from "./pictures.js";

/** Cases one picture holds at most. */
export const maxCases = 24;

export type LookInput = {
  /** One screen, several, or all. */
  readonly screen?: string | readonly string[];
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
      /** Of several screens, those `cut` left out in whole or in part. */
      readonly left?: readonly string[];
      /** Those of them with more cases of their own than one picture holds. */
      readonly crowded?: readonly string[];
      /** The layer the picture crops to. */
      readonly layer?: string;
      readonly component?: string;
      /** A component's root layer, which its sheet draws as the instance. */
      readonly root?: string;
    };

type Left = { readonly left?: readonly string[]; readonly crowded?: readonly string[] };
type Target =
  | { readonly gone: "screen" | "component"; readonly name: string }
  | {
      readonly gone?: undefined;
      readonly screen: Screen;
      readonly find: Finder;
      readonly root?: string;
    };
type Finder = (name: string) => string | undefined;

/** What one plan draws: a screen, or a component alone. */
type OneInput = Omit<LookInput, "screen"> & { readonly screen?: string };

function target(doc: DesignFile, input: OneInput): Target {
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

/** The screens asked for: a list, or all of them (unless a screen is called that). */
function screensAsked(doc: DesignFile, input: LookInput): readonly (string | undefined)[] {
  if (typeof input.screen === "object") return [...new Set(input.screen)];
  if (input.screen !== "all" || input.component !== undefined || screenById(doc, "all"))
    return [input.screen];
  const all = allScreens(doc).map((screen) => screen.id);
  // Without any, "all" is a screen that isn't there.
  return all.length ? all : [input.screen];
}

/** What a look draws: one screen's cases, or several screens' in turn, `maxCases` in all. */
export function lookPlan(doc: DesignFile, input: LookInput): LookPlan {
  const plans = screensAsked(doc, input).map((screen) =>
    onePlan(doc, { ...input, ...(screen === undefined ? { screen: undefined } : { screen }) }),
  );
  return plans.length === 1 && plans[0] ? plans[0] : severalPlan(doc, plans);
}

export type Touched = { readonly screen: string; readonly state?: string };

/** What an edit changed, drawn in every mode: a screen's states it changed, all when Default did. */
export function changedPlan(doc: DesignFile, touched: readonly Touched[]): LookPlan | undefined {
  const plans = [...new Set(touched.map((item) => item.screen))].flatMap((screen) => {
    const states = touched.filter((item) => item.screen === screen).map((item) => item.state);
    const asked = states.includes(undefined) ? ["all"] : [...new Set(states)];
    return asked.map((state) => onePlan(doc, { screen, mode: "all", ...(state && { state }) }));
  });
  // A screen or state the edit took away has no picture; the answer names it as removed.
  const drawn = plans.filter((plan) => plan.gone === undefined);
  return drawn.length ? severalPlan(doc, drawn) : undefined;
}

/** Several plans as one picture; the first that names something gone is the answer. */
function severalPlan(doc: DesignFile, plans: readonly LookPlan[]): LookPlan {
  const gone = plans.find((plan) => plan.gone !== undefined);
  if (gone) return gone;
  const drawn = plans.filter((plan) => plan.gone === undefined);
  const all = drawn.flatMap((plan) => plan.cases);
  const cases = all.slice(0, maxCases);
  const shown = new Set(cases.map((item) => item.screen));
  const screens = [...shown].flatMap((id) => {
    const screen = screenById(doc, id);
    return screen ? [screen, ...screensBeneath(doc, screen)] : [];
  });
  const left = [
    ...all.slice(maxCases).map((item) => item.screen),
    ...drawn.flatMap((plan) => (plan.cut && plan.cases[0] ? [plan.cases[0].screen] : [])),
  ];
  return {
    file: {
      ...doc,
      pages: [{ id: "look", name: "look", screens: [...new Set(screens)] }],
      links: (doc.links ?? []).filter((link) => shown.has(link.from.screen)),
    },
    cases,
    unmatched: drawn.flatMap((plan) =>
      plan.unmatched.map((item) => `${plan.cases[0]?.screen} ${item}`),
    ),
    cut: left.length > 0,
    ...(left.length > 0 && {
      left: [...new Set(left)],
      crowded: [...new Set(left)].filter(
        (id) =>
          drawn.some((plan) => plan.cut && plan.cases[0]?.screen === id) ||
          all.filter((item) => item.screen === id).length > maxCases,
      ),
    }),
    ...(drawn[0]?.layer !== undefined && { layer: drawn[0].layer }),
  };
}

function onePlan(doc: DesignFile, input: OneInput): LookPlan {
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

/** Below this a phone's small print is a few px tall: enough to see a layout, not its details. */
const legible = 0.6;

/** What an answer says of a picture drawn too small to judge details from. */
export const smallNote = ({ scale }: PictureReport) =>
  scale !== undefined && scale < legible
    ? {
        drawn: `at ${scale} of its size: details can't be judged here; look at fewer screens or states, or one layer`,
      }
    : {};

/** How to go on to the cases a picture had no room for; `same` repeats what else was asked. */
export function nextScreens({ left = [], crowded = [] }: Left, same: string): string {
  const others = left.filter((id) => !crowded.includes(id));
  const some = JSON.stringify(others.slice(0, maxCases));
  const more = others.length - maxCases;
  return [
    `Only the first ${maxCases} cases are drawn.`,
    others.length &&
      `Next, look with screen: ${some} and ${same}${more > 0 ? `, then ${more} more in turn; outline lists every screen` : ""}.`,
    crowded.length &&
      `More than ${maxCases} on their own, so ask for one state, mode or width at a time: ${crowded.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * A look in words when nothing was compared: each case by name, in the picture's order, what
 * they share said once, and each problem with the cases that have it, within `room` bytes.
 */
export function lookWords(report: PictureReport, room = answerBudget - 2048) {
  const cases = report.cases ?? [];
  const sizes = new Set(cases.map((item) => item.size));
  const several = sizes.size > 1;
  const problems = new Map<string, string[]>();
  for (const item of cases)
    for (const problem of item.problems ?? []) {
      const key = `${item.screen}\n${problem}`;
      problems.set(key, [...(problems.get(key) ?? []), caseName(item, several)]);
    }
  const says = {
    cases: cases.map((item) => caseName(item, several)),
    ...(!several && cases[0] && { size: cases[0].size }),
    ...smallNote(report),
    fonts: [...new Set(cases.flatMap((item) => item.fonts ?? []))],
  };
  const lines = [...problems].map(
    ([key, where]) => `${key.slice(key.indexOf("\n") + 1)} (${where.join(", ")})`,
  );
  const { taken, next } = fitting(lines, 0, room - sizeOf(says), sizeOf);
  const more = next === undefined ? [] : [`${lines.length - next} more: look at fewer screens`];
  return { ...says, problems: lines.length ? [...taken, ...more] : "none measured" };
}
