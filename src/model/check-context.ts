// What every check of a file shares: the problems it collects (a few at most) and the
// file's parts a layer is checked against.
import type { Screen, ScreenState, Tokens } from "./types.js";

export type Problem = { readonly at: string; readonly message: string };

export const maxProblems = 8;

export type Context = {
  readonly problems: Problem[];
  readonly tokens?: Tokens;
  readonly assets?: Readonly<Record<string, unknown>>;
  readonly components?: Readonly<Record<string, unknown>>;
  readonly motions?: Readonly<Record<string, unknown>>;
  /** For a component's own check: the set it is kept in, the file's or its library's. */
  readonly siblings?: Readonly<Record<string, unknown>>;
  /** Components passed their own checks, so instances can be checked against them. */
  readonly componentsOk?: boolean;
  readonly icon?: (name: string) => boolean;
  /** The file's breakpoint names, for layers' `at`. */
  readonly breakpoints?: ReadonlySet<string>;
};

export function report(context: Context, at: string, message: string) {
  if (context.problems.length < maxProblems) context.problems.push({ at, message });
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A screen's states that read, for what names them: the rest were refused with the screen. */
export const statesOf = (screen: Screen | undefined): readonly ScreenState[] =>
  Array.isArray(screen?.states)
    ? screen.states.filter((state): state is ScreenState => record(state))
    : [];
