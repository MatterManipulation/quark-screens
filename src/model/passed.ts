// The parts of a file that passed their checks, so an edit checks only what it changed. This
// holds because a design is never changed in place: a changed part is a new object.
import { type Context, maxProblems, record } from "./check-context.js";

const passed = new WeakMap<object, readonly unknown[]>();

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
  if (clean && record(part)) passed.set(part, against);
}
