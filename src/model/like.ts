type Fields = Readonly<Record<string, unknown>>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const idOf = (value: unknown) => (isFields(value) ? value.id : undefined);

/**
 * `now` with every part that reads the same in `held` (each value, and its keys in the same
 * order) as that very object, so what was checked or drawn there needn't be again (passed.ts).
 * Neither is changed. Each part of `held` is met at most once, so a `held` that passed its
 * checks bounds both how deep this goes and how much it compares, whatever `now` is.
 */
export function like<T>(held: unknown, now: T): T {
  if (Object.is(held, now)) return now;
  if (Array.isArray(now)) return Array.isArray(held) ? (likeList(held, now) as T) : now;
  return isFields(now) && isFields(held) ? (likeFields(held, now) as T) : now;
}

function likeList(held: readonly unknown[], now: readonly unknown[]): readonly unknown[] {
  let byId: Map<unknown, unknown> | undefined;
  // Screens and layers are met by ID: one put in front moves the rest. Those without, by place.
  const meet = (item: unknown, index: number) => {
    const id = idOf(item);
    const inPlace = idOf(held[index]) === id;
    if (id === undefined || (inPlace && !byId)) return inPlace ? held[index] : undefined;
    // Those before were met in their place; one met here goes, so a second of its ID is new.
    byId ??= new Map(held.slice(index).map((each) => [idOf(each), each]));
    const met = byId.get(id);
    byId.delete(id);
    return met;
  };
  let same = now.length === held.length;
  let next: unknown[] | undefined;
  for (let index = 0; index < now.length; index++) {
    const item = now[index];
    const kept = like(meet(item, index), item);
    if (!Object.is(kept, held[index])) same = false;
    if (kept === item) continue;
    next ??= [...now];
    next[index] = kept;
  }
  return same ? held : (next ?? now);
}

function likeFields(held: Fields, now: Fields): Fields {
  const keys = Object.keys(now);
  const before = Object.keys(held);
  let same = keys.length === before.length;
  let next: Record<string, unknown> | undefined;
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index] as string;
    const had = Object.hasOwn(held, key) ? held[key] : undefined;
    const kept = like(had, now[key]);
    if (key !== before[index] || !Object.is(kept, had)) same = false;
    if (kept === now[key]) continue;
    next ??= { ...now };
    next[key] = kept;
  }
  return same ? held : (next ?? now);
}
