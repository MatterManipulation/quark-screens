// What the hand does to screens and pages, as the same ops agents send: rename, duplicate
// (`screen` with `from`), move to another page (`screen` with `page`, placed right of that
// page's screens), delete, and add, rename or delete a page. Pure, so menus, drags and
// tests share one rule each.
import { freeId } from "../../src/model/duplicate.js";
import { allScreens, type Op, pageOf, screenById } from "../../src/model/edit.js";
import { nextPosition } from "../../src/model/edit-parts.js";
import type { DesignFile, Screen } from "../../src/model/types.js";
import { sameWidthAs } from "../../src/model/under.js";

/** The first of `base`, `base 2`… no item in `names` has. */
function freeLabel(names: readonly string[], base: string): string {
  const taken = new Set(names);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** A copy of a screen on its page, its states and links with it, named "Home 2". */
export function duplicateScreenOps(
  doc: DesignFile,
  screen: string,
): { readonly ops: readonly Op[]; readonly id: string } | undefined {
  const source = screenById(doc, screen);
  const page = pageOf(doc, screen);
  if (!source || !page) return undefined;
  const screens = allScreens(doc);
  const id = freeId(screen.replace(/-\d+$/, ""), new Set(screens.map((item) => item.id)));
  // "Home" → "Home 2", "Screen 1" → "Screen 2": the next free count of the name's stem.
  const stem = source.name.replace(/ \d+$/, "");
  const names = screens.map((item) => item.name);
  let n = 2;
  while (names.includes(`${stem} ${n}`)) n++;
  return {
    id,
    ops: [
      {
        op: "screen",
        id,
        from: screen,
        page: page.id,
        name: `${stem} ${n}`,
      },
    ],
  };
}

/** A screen's new width, or a device's width and height. A screen drawn over another keeps its
 * width, so all of them take the new one in the same step; those as tall as the screen was take
 * a device's height too. */
export function resizeScreenOps(
  doc: DesignFile,
  screen: Screen,
  size: { readonly w: number; readonly h?: Screen["h"] },
): readonly Op[] {
  const others = size.w === screen.w ? [] : sameWidthAs(allScreens(doc), screen.id).slice(1);
  return [
    { op: "screen", id: screen.id, ...size },
    ...others.map(
      ({ id, h }): Op => ({
        op: "screen",
        id,
        w: size.w,
        ...(size.h !== undefined && h === screen.h && { h: size.h }),
      }),
    ),
  ];
}

/** Move a screen to another page, right of the screens already there. */
export function moveScreenOps(
  doc: DesignFile,
  screen: string,
  page: string,
): readonly Op[] | undefined {
  const target = doc.pages.find((item) => item.id === page);
  if (!target || pageOf(doc, screen)?.id === page) return undefined;
  const spot = nextPosition(target);
  return [{ op: "screen", id: screen, page, x: spot.x, y: spot.y }];
}

/** A new page at the end, named "Page 2". */
export function newPageOps(doc: DesignFile): { readonly ops: readonly Op[]; readonly id: string } {
  const id = freeId("page", new Set(doc.pages.map((page) => page.id)));
  const name = freeLabel(
    doc.pages.map((page) => page.name),
    `Page ${doc.pages.length + 1}`,
  );
  return { id, ops: [{ op: "page", id, name }] };
}

/** Delete a page and the screens on it, in one step; the last page stays. */
export function deletePageOps(doc: DesignFile, page: string): readonly Op[] | undefined {
  const found = doc.pages.find((item) => item.id === page);
  if (!found || doc.pages.length < 2) return undefined;
  return [
    ...found.screens.map((screen) => ({ op: "remove_screen" as const, id: screen.id })),
    { op: "remove_page", id: page },
  ];
}

/** Move a screen onto a new page of its own. */
export function moveToNewPageOps(doc: DesignFile, screen: string): readonly Op[] {
  const page = newPageOps(doc);
  return [...page.ops, { op: "screen", id: screen, page: page.id, x: 0, y: 0 }];
}

/** A menu's acts, each disabled with `reason` while the sidebar may not write (a past Version
 * is on the board); unchanged when there is no reason. */
export function lockedGroups<Groups extends readonly (readonly object[])[]>(
  groups: Groups,
  reason: string | undefined,
): Groups {
  if (!reason) return groups;
  // Each item keeps its own shape, with `disabled` added: the same groups' type.
  return groups.map((group) => group.map((item) => ({ ...item, disabled: reason }))) as never;
}
