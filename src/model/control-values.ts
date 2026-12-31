// A control draws only the values it knows: a switch given "yes" is off, a segmented control given
// a label it doesn't have shows its first. An agent's edit that leaves one so is refused.
import { componentSheet } from "./component-look.js";
import { drawnTree } from "./components.js";
import { bindPattern } from "./data.js";
import { allScreens } from "./edit.js";
import { effectiveComponents } from "./library-view.js";
import type { DesignFile, Node, Screen } from "./types.js";
import type { Problem } from "./validate.js";

/** What a control's `value` should be, when it can't show the one it has. */
function wanted({ type, value, labels }: Node): string | undefined {
  // Without one it draws its own default; {data.done} is filled from sample rows.
  if (typeof value !== "string" || value.search(bindPattern) >= 0) return undefined;
  if (type === "switch") return /^(on|off|true|false)$/.test(value) ? undefined : '"on" or "off"';
  const amount = value.trim() ? Number(value) : Number.NaN;
  if (type === "progress" || type === "slider")
    // 0.4 would draw as next to nothing, where 40 was meant.
    return amount === 0 || (amount >= 1 && amount <= 100) ? undefined : '"0" to "100", like "40"';
  if (type !== "segmented") return undefined;
  const drawn = Array.isArray(labels) && labels.length ? labels : ["First", "Second"];
  return drawn.includes(value as never) ? undefined : `one of its labels: ${drawn.join(", ")}`;
}

type Unshown = Problem & { readonly key: string };
/** By `key`, what it holds and what it takes: the same one copied elsewhere has the same. */
function unshown(node: Node, at: string): readonly Unshown[] {
  const want = wanted(node);
  const found = { at: `${at}/${node.id}`, message: `value: give ${want}.` };
  const inside = (node.children ?? []).flatMap((child) => unshown(child, at));
  return want ? [{ ...found, key: `${node.value} ${want}` }, ...inside] : inside;
}
const onScreen = (file: DesignFile, screen: Screen) =>
  [undefined, ...(screen.states ?? []).map((state) => state.id)].flatMap((state) =>
    unshown(drawnTree(file, screen, state), `screens/${screen.id}`),
  );

/** The controls an edit leaves with a value they can't show, but for what the design, or a
 * library it links, already held: copied or placed, that isn't the edit's own. */
export function unshownValues(before: DesignFile, after: DesignFile): readonly Problem[] {
  const [old = [], now = []] = [before, after].map(allScreens);
  const same = new Set(old.map((screen) => JSON.stringify(screen)));
  const left = now
    .filter((screen) => !same.has(JSON.stringify(screen)))
    .flatMap((screen) => onScreen(after, screen));
  if (!left.length) return left;
  // Each component in each of its variants, as `look` draws one alone.
  const parts = { ...after, components: before.components };
  const sheets = Object.keys(effectiveComponents(parts) ?? {}).flatMap(
    (id) => componentSheet(parts, id)?.screen ?? [],
  );
  const held = [
    ...old.flatMap((screen) => onScreen(before, screen)),
    ...sheets.flatMap((screen) => onScreen(parts, screen)),
  ].map(({ key }) => key);
  return left.filter(({ key }) => !held.includes(key));
}
