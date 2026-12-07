// What an edit or a proposal changed, as the proposal bar and edit answers count it.
import { changedComponents, screensUsing } from "./model/components.js";
import { allScreens, screenById } from "./model/edit.js";
import { effectiveComponents, effectiveTokens } from "./model/library-view.js";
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
  const was = before && effectiveTokens(before).set;
  const now = effectiveTokens(after).set;
  const tokens = Object.keys({ ...was, ...now }).filter(
    (name) => JSON.stringify(was?.[name]) !== JSON.stringify(now[name]),
  ).length;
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
  return { screens: [...screens, ...redrawn, ...removed], tokens, links, data, checks, motions };
}
