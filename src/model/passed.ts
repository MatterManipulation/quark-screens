// The parts of a file that passed their checks, so an edit checks only what it could have
// broken. A check is handed the file's shared parts (tokens, pictures, components, motions)
// wrapped, so whatever it looks up is noted by itself: the part stays passed while it is the
// same object and each of those lookups still finds the same. This holds because a design is
// never changed in place: a changed part is a new object. The test suite locks what passed and
// what an edit is given, and really runs every check skipped here (vitest.config.ts): a change
// in place, or a skip that hides a problem, throws there.
import { type Context, maxProblems, record } from "./check-context.js";
import type { Tokens } from "./types.js";

type Named = Readonly<Record<string, unknown>>;
type Pass = {
  readonly whole: readonly unknown[];
  /** By shared part, each name the check looked up and what it found. */
  readonly found: readonly ReadonlyMap<string, unknown>[];
};

/** By part, then by what it passed as: one component may stand under two names. */
const passed = new WeakMap<object, Map<string, Pass>>();
/** Only the tests: locking a large design slows its first check. */
const locks = typeof process !== "undefined" && process.env.SCREENS_LOCK_DESIGNS === "1";

/** In tests, makes a change in place to any of `value` throw; elsewhere does nothing. */
export function lockInTests(value: unknown) {
  if (!locks || typeof value !== "object" || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const inner of Object.values(value)) lockInTests(inner);
}

const absent = Symbol("absent");
const lookUp = (named: Named, name: string) => (Object.hasOwn(named, name) ? named[name] : absent);
const isColor = (value: unknown) => record(value) && value.type === "color";
/** No check of a part reads a colour's value, only that it is one: recolouring breaks nothing. */
const same = (a: unknown, b: unknown) => a === b || (isColor(a) && isColor(b));
const unread = {
  get() {
    throw new Error("A part's check read a colour's value, which `same` doesn't compare");
  },
};
/** `set` for tests, where reading a colour's value throws: a change of it would be missed. */
const valueless = (set: Named): Named =>
  Object.fromEntries(
    Object.entries(set).map(([name, token]) => [
      name,
      isColor(token)
        ? Object.defineProperties({ type: "color" }, { value: unread, modes: unread })
        : token,
    ]),
  );

/** What each wrapped part stands for. */
const wraps = new WeakMap<object, object>();
/** The file's own part, where a check was handed it wrapped. What is read here isn't noted. */
export const unwrapped = <T extends object>(part: T): T =>
  (wraps.get(part) as T | undefined) ?? part;

/** `named`, noting what is looked up in it; `list` when it is gone through instead. */
function watched(named: Named, found: Map<string, unknown>, list: () => void): Named {
  const note = (name: string | symbol) => {
    if (typeof name === "string") found.set(name, lookUp(named, name));
    else list();
  };
  const wrapped = new Proxy(named, {
    get(target, name) {
      note(name);
      return Reflect.get(target, name);
    },
    has(target, name) {
      note(name);
      return Reflect.has(target, name);
    },
    getOwnPropertyDescriptor(target, name) {
      note(name);
      return Reflect.getOwnPropertyDescriptor(target, name);
    },
    ownKeys(target) {
      list();
      return Reflect.ownKeys(target);
    },
  });
  wraps.set(wrapped, named);
  return wrapped;
}

/** Runs a part's check with `context` to read, or skips it: see `remembering`. */
export type Once = (part: unknown, as: string, check: (context: Context) => void) => void;

/**
 * Checks parts against `context`, each only when it hasn't passed before with everything it
 * read there the same. `also` is what else the checks read, compared as it is. A part with a
 * problem is checked, and reported, each time.
 */
export function remembering(context: Context, also: readonly unknown[] = []): Once {
  const { problems, componentsOk, icon, breakpoints, tokens, ...named } = context;
  // Typed so that anything new in Context is compared by name, or doesn't compile.
  const { assets = {}, components = {}, motions = {}, siblings = {}, ...rest } = named;
  const _none: Record<string, never> = rest;
  const shared: readonly Named[] = [tokens?.set ?? {}, assets, components, motions, siblings];
  const [set = {}, ...others] = shared;
  const handed = locks ? [valueless(set), ...others] : shared;
  const whole = [icon, JSON.stringify([tokens?.modes, breakpoints && [...breakpoints]]), ...also];
  const holds = (pass: Pass) =>
    pass.whole.length === whole.length &&
    pass.whole.every((item, index) => item === whole[index]) &&
    pass.found.every((found, index) => {
      const now = shared[index] as Named;
      for (const [name, was] of found) if (!same(was, lookUp(now, name))) return false;
      return true;
    });

  return (part, as, check) => {
    const known = record(part) ? passed.get(part)?.get(as) : undefined;
    if (known && holds(known)) return skip(context, as, check);
    let listed = false;
    const found = shared.map(() => new Map<string, unknown>());
    const own = handed.map((item, index) =>
      watched(item, found[index] as Map<string, unknown>, () => {
        listed = true;
      }),
    );
    const before = problems.length;
    check({
      ...context,
      tokens: tokens && { modes: tokens.modes, set: own[0] as Tokens["set"] },
      assets: own[1],
      components: own[2],
      motions: own[3],
      siblings: own[4],
    });
    // A full list drops new problems, so nothing passes under one.
    const clean = before < maxProblems && problems.length === before;
    // Until components hold together, the instances in a part aren't checked.
    if (!clean || listed || !componentsOk || !record(part)) return;
    const passes = passed.get(part) ?? new Map<string, Pass>();
    passed.set(part, passes.set(as, { whole, found }));
    if (locks) for (const item of [part, ...whole, ...shared]) lockInTests(item);
  };
}

/** Skips a check that can't find anything. In tests it is really run, and throws if it does. */
export function skip(context: Context, as: string, check: (context: Context) => void) {
  if (!locks) return;
  const missed: Context["problems"] = [];
  check({ ...context, problems: missed });
  const [first] = missed;
  if (first) throw new Error(`Skipped as passed (${as}), yet ${first.at}: ${first.message}`);
}
