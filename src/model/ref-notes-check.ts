// A screen's refNotes: what whoever pinned each reference declared about it (ignore areas,
// layers that change every time, moving specks on the ground, the picture's scale).
import { type Context, record, report } from "./check-context.js";

const most = { areas: 32, layers: 64 };
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Every layer ID in a screen's tree. */
function layerIds(node: unknown, into = new Set<string>()): Set<string> {
  if (!record(node)) return into;
  if (typeof node.id === "string") into.add(node.id);
  if (Array.isArray(node.children)) for (const child of node.children) layerIds(child, into);
  return into;
}

/** Every layer ID a state's delta brings in (replaced, added or edited subtrees). */
function deltaIds(delta: unknown, into: Set<string>): Set<string> {
  if (!record(delta)) return into;
  layerIds(delta.replace, into);
  if (Array.isArray(delta.add)) for (const node of delta.add) layerIds(node, into);
  if (Array.isArray(delta.edit))
    for (const part of delta.edit) if (record(part)) deltaIds(part.delta, into);
  return into;
}

/** The layer IDs drawn in a state: Default's and those its delta brings. */
function stateIds(screen: Record<string, unknown>, state: string): Set<string> {
  const ids = layerIds(screen.root);
  const found = Array.isArray(screen.states)
    ? screen.states.find((item) => record(item) && item.id === state)
    : undefined;
  return record(found) ? deltaIds(found.delta, ids) : ids;
}

/** A changing layer is one of the state's own, or a layer inside a component instance of it
 * (as look names it: "instance/inner"). */
const known = (ids: ReadonlySet<string>, id: string) => ids.has(id.split("/")[0] ?? id);

function noteProblem(note: Record<string, unknown>, ids: ReadonlySet<string>): string | undefined {
  const extra = Object.keys(note).find(
    (key) => !["ignore", "changing", "specks", "scale"].includes(key),
  );
  if (extra) return `${extra} isn't a note; use ignore, changing, specks or scale.`;
  const { ignore, changing, specks, scale } = note;
  if (
    ignore !== undefined &&
    !(
      Array.isArray(ignore) &&
      ignore.length <= most.areas &&
      ignore.every(
        (area) =>
          Array.isArray(area) &&
          area.length === 4 &&
          area.every(isNumber) &&
          (area[2] as number) > 0 &&
          (area[3] as number) > 0,
      )
    )
  )
    return `ignore: give up to ${most.areas} areas as [x, y, w, h] in design px.`;
  if (
    changing !== undefined &&
    !(
      Array.isArray(changing) &&
      changing.length <= most.layers &&
      changing.every((id) => typeof id === "string" && id.length > 0)
    )
  )
    return `changing: give up to ${most.layers} layer IDs.`;
  const unknown = (changing as string[] | undefined)?.find((id) => !known(ids, id));
  if (unknown) return `changing: ${unknown} isn't a layer of this screen.`;
  if (specks !== undefined && specks !== true) return "specks: give true, or leave it out.";
  if (scale !== undefined && !(isNumber(scale) && scale >= 0.25 && scale <= 8))
    return "scale: give the picture's screen px per design px, 0.25 to 8.";
  return undefined;
}

export function checkRefNotes(
  context: Context,
  at: string,
  screen: Record<string, unknown>,
  modes: readonly string[],
) {
  const notes = screen.refNotes;
  if (notes === undefined) return;
  if (!record(notes))
    return report(context, at, 'refNotes: give notes by "state" or "state/mode", as refs.');
  const states = new Set([
    "default",
    ...(Array.isArray(screen.states)
      ? screen.states.map((state) => (record(state) ? String(state.id) : ""))
      : []),
  ]);
  const pinned = new Set([
    ...(record(screen.refs) ? Object.keys(screen.refs) : []),
    ...(typeof screen.ref === "string" ? ["default"] : []),
  ]);
  for (const [key, note] of Object.entries(notes)) {
    const [state = "", mode, extra] = key.split("/");
    if (extra !== undefined || !states.has(state) || (mode !== undefined && !modes.includes(mode)))
      report(context, at, `refNotes: ${key} isn't "state" or "state/mode" of this screen.`);
    else if (!pinned.has(key))
      // A note is about one picture: the one pinned by the same key, never another's.
      report(
        context,
        at,
        `refNotes: no picture is pinned by ${key}; pin one in refs under ${key}.`,
      );
    else if (!record(note)) report(context, at, `refNotes: the note for ${key} isn't an object.`);
    else {
      const problem = noteProblem(note, stateIds(screen, state));
      if (problem) report(context, at, `refNotes ${key}: ${problem}`);
    }
  }
}
