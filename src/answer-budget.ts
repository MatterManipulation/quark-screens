// The byte budget every agent answer keeps, and paging that stays inside it.

/** Answers stay well under the tool's 64 KB limit, measured as sent. */
export const answerBudget = 48 * 1024;
const encoder = new TextEncoder();
export const sizeOf = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
/** Room kept for the `more` and `cursor` a paged answer adds. */
export const pageNote = 200;

/**
 * Items from `start` while their bytes fit `room`; at least one, shrunk if it must be,
 * so a cursor always moves on.
 */
export function fitting<T>(
  items: readonly T[],
  start: number,
  room: number,
  cost: (item: T) => number,
  shrink: (item: T) => T = (item) => item,
): { readonly taken: readonly T[]; readonly next?: number } {
  const taken: T[] = [];
  let used = 0;
  let index = start;
  for (; index < items.length; index++) {
    let item = items[index] as T;
    let size = cost(item) + 1;
    if (used + size > room && !taken.length) {
      item = shrink(item);
      size = cost(item) + 1;
    }
    if (used + size > room && taken.length) break;
    taken.push(item);
    used += size;
  }
  return { taken, ...(index < items.length && { next: index }) };
}
