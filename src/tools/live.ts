// Live state brought up to date in place, so Matter sends its windows only what differs.

type Fields = { [key: string]: unknown };
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Makes a state's draft read as `next`; a list that differs is replaced whole. */
export function mend(draft: object, next: object): void {
  const [now, wanted] = [draft as Fields, next as Fields];
  for (const key of Object.keys(now)) if (wanted[key] === undefined) delete now[key];
  for (const [key, value] of Object.entries(wanted)) {
    const held = now[key];
    if (isFields(held) && isFields(value)) mend(held, value);
    else if (held !== value) now[key] = value;
  }
}

/** As `mend`, for a list whose rows have IDs: each row in place, then the order. */
export function mendRows<Row extends { id: string }>(rows: Row[], next: readonly Row[]): void {
  const place = new Map(next.map((row, index) => [row.id, index]));
  for (let at = rows.length - 1; at >= 0; at--)
    if (!place.has((rows[at] as Row).id)) rows.splice(at, 1);
  const held = new Map(rows.map((row) => [row.id, row]));
  for (const row of next) {
    const now = held.get(row.id);
    if (now) mend(now, row);
    else rows.push(row);
  }
  rows.sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0));
}
