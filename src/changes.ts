// What an edit or a proposal changed, as the proposal bar and edit answers count it.
import { changedComponents, screensUsing } from "./model/components.js";
import { allScreens, screenById } from "./model/edit.js";
import type { DesignFile } from "./model/types.js";

/** Which screens differ between two documents, and how many tokens. */
export function changes(before: DesignFile | undefined, after: DesignFile) {
  const old = new Map(
    (before ? allScreens(before) : []).map((screen) => [screen.id, JSON.stringify(screen)]),
  );
  const screens = allScreens(after)
    .filter((screen) => old.get(screen.id) !== JSON.stringify(screen))
    .map((screen) => screen.id);
  // A screen that draws a changed component changed too, even when its own layers didn't.
  const drawsChanged = screensUsing(after, changedComponents(before, after));
  const redrawn = allScreens(after)
    .map((screen) => screen.id)
    .filter((id) => drawsChanged.has(id) && !screens.includes(id));
  const removed = [...old.keys()].filter((id) => !screenById(after, id));
  const tokens = Object.keys({ ...before?.tokens.set, ...after.tokens.set }).filter(
    (name) => JSON.stringify(before?.tokens.set[name]) !== JSON.stringify(after.tokens.set[name]),
  ).length;
  const linkSet = (doc: DesignFile | undefined) =>
    new Set((doc?.links ?? []).map((link) => JSON.stringify(link)));
  const was = linkSet(before);
  const now = linkSet(after);
  const links =
    [...now].filter((link) => !was.has(link)).length +
    [...was].filter((link) => !now.has(link)).length;
  const keyed = <T>(of: (doc: DesignFile) => Record<string, T>) =>
    Object.keys({ ...(before ? of(before) : {}), ...of(after) }).filter(
      (key) =>
        JSON.stringify(before ? of(before)[key] : undefined) !== JSON.stringify(of(after)[key]),
    ).length;
  const data = keyed((doc) => doc.data ?? {});
  const checks = keyed((doc) => Object.fromEntries((doc.checks ?? []).map((c) => [c.id, c])));
  return { screens: [...screens, ...redrawn, ...removed], tokens, links, data, checks };
}
