// The parts of a file that passed their checks, so an edit checks only what it changed. This
// holds because a design is never changed in place: a changed part is a new object. The test
// suite locks what passed and what an edit is given (vitest.config.ts): changing it there throws.
import { type Context, maxProblems, record } from "./check-context.js";

const passed = new WeakMap<object, readonly unknown[]>();
/** Only the tests: locking a large design slows its first check. */
const locks = typeof process !== "undefined" && process.env.SCREENS_LOCK_DESIGNS === "1";

/** In tests, makes a change in place to any of `value` throw; elsewhere does nothing. */
export function lockInTests(value: unknown) {
  if (!locks || typeof value !== "object" || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const inner of Object.values(value)) lockInTests(inner);
}

/**
 * Runs `check` on `part` unless it passed before `against` the same objects: everything
 * `check` reads besides the part itself. A part with a problem is checked, and reported, each time.
 */
export function checkOnce(
  context: Context,
  part: unknown,
  against: readonly unknown[],
  check: () => void,
): void {
  const known = record(part) ? passed.get(part) : undefined;
  if (known && against.every((item, index) => item === known[index])) return;
  const before = context.problems.length;
  check();
  // A full list drops new problems, so nothing passes under one.
  const clean = before < maxProblems && context.problems.length === before;
  if (!clean || !record(part)) return;
  passed.set(part, against);
  if (locks) for (const item of [part, ...against]) lockInTests(item);
}
