// What an edit or a proposal changed, as the proposal bar and edit answers count it.
import { isDeepStrictEqual } from "node:util";
import { changedComponents, screensUsing } from "./model/components.js";
import { allScreens, screenById } from "./model/edit.js";
import { effectiveComponents, effectiveTokens } from "./model/library-view.js";
import type { DesignFile } from "./model/types.js";

export type TokenDiff = {
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
  readonly total: number;
};

/** How many effective tokens were added, changed and removed, and how many the file holds now. */
export function tokenChanges(before: DesignFile | undefined, after: DesignFile): TokenDiff {
  const was = before ? effectiveTokens(before).set : {};
  const now = effectiveTokens(after).set;
  let added = 0;
  let changed = 0;
  let removed = 0;
  for (const name of Object.keys(now)) {
    if (!Object.hasOwn(was, name)) added++;
    else if (!isDeepStrictEqual(was[name], now[name])) changed++;
  }
  for (const name of Object.keys(was)) {
    if (!Object.hasOwn(now, name)) removed++;
  }
  return { added, changed, removed, total: Object.keys(now).length };
}

/** Which screens differ between two documents, and how many tokens. */
export function changes(before: DesignFile | undefined, after: DesignFile) {
  const old = new Map(
    (before ? allScreens(before) : []).map((screen) => [screen.id, JSON.stringify(screen)]),
  );
  const screens = allScreens(after)
    .filter((screen) => old.get(screen.id) !== JSON.stringify(screen))
    .map((screen) => screen.id);
  // A screen that draws a changed component changed too, even when its own layers didn't.
  // Linked libraries' components and tokens count as the file's: pulling an update redraws.
  const drawsChanged = screensUsing(
    { ...after, components: effectiveComponents(after) },
    changedComponents(before && { components: effectiveComponents(before) }, {
      components: effectiveComponents(after),
    }),
  );
  const redrawn = allScreens(after)
    .map((screen) => screen.id)
    .filter((id) => drawsChanged.has(id) && !screens.includes(id));
  const removed = [...old.keys()].filter((id) => !screenById(after, id));
  const tokenDiff = tokenChanges(before, after);
  const tokens = tokenDiff.added + tokenDiff.changed + tokenDiff.removed;
  const linkSet = (doc: DesignFile | undefined) =>
    new Set((doc?.links ?? []).map((link) => JSON.stringify(link)));
  const linksBefore = linkSet(before);
  const linksAfter = linkSet(after);
  const links =
    [...linksAfter].filter((link) => !linksBefore.has(link)).length +
    [...linksBefore].filter((link) => !linksAfter.has(link)).length;
  const keyed = <T>(of: (doc: DesignFile) => Record<string, T>) =>
    Object.keys({ ...(before ? of(before) : {}), ...of(after) }).filter(
      (key) =>
        JSON.stringify(before ? of(before)[key] : undefined) !== JSON.stringify(of(after)[key]),
    ).length;
  const data = keyed((doc) => doc.data ?? {});
  const checks = keyed((doc) => Object.fromEntries((doc.checks ?? []).map((c) => [c.id, c])));
  const motions = keyed((doc) => doc.motions ?? {});
  return {
    screens: [...screens, ...redrawn, ...removed],
    /** Those a changed component draws differently, whatever of their own changed. */
    redrawn: [...drawsChanged],
    tokens,
    tokenDiff,
    links,
    data,
    checks,
    motions,
  };
}
