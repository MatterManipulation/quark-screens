// Where a layer dragged in a layout would land under the pointer: the parent it goes into,
// its place among the parent's layers, and the line that shows it, in the screen's pixels.
import { templateOf } from "../../src/model/data.js";
import { findNode, findParent } from "../../src/model/states.js";
import type { Node } from "../../src/model/types.js";
import type { Box } from "./HandMarks.js";
import { canDropInto, dropIndex } from "./hand.js";

export type Drop = {
  readonly screen: string;
  readonly line: Box;
  readonly parent: string;
  readonly at: number;
};

/** Where a layer in a layout would land under the pointer, with the line that shows it. */
export function dropAt(
  frame: HTMLElement | undefined,
  tree: Node | undefined,
  screen: string,
  layer: string,
  clientX: number,
  clientY: number,
): Drop | undefined {
  const art = frame?.querySelector<HTMLElement>(".screens-art");
  if (!frame || !art || !tree) return undefined;
  const ids = document
    .elementsFromPoint(clientX, clientY)
    .filter((el) => art.contains(el))
    .map((el) => el.closest("[data-layer]")?.getAttribute("data-layer"))
    .filter((id): id is string => !!id)
    // A row a repeat drew stands for the layer it copies.
    .map(templateOf);
  const into = ids
    .flatMap((id) => {
      const node = findNode(tree, id);
      return node?.type === "frame" ? [id] : [findParent(tree, id)?.id ?? ""];
    })
    .find((id) => id && canDropInto(tree, layer, id));
  const parent = into ? findNode(tree, into) : undefined;
  if (!parent || !into) return undefined;
  const a = art.getBoundingClientRect();
  const scale = a.width / art.offsetWidth || 1;
  const row = parent.dir === "row";
  const rectOf = (id: string) =>
    art.querySelector(`[data-layer="${CSS.escape(id)}"]`)?.getBoundingClientRect();
  const kids = (parent.children ?? [])
    .filter((child) => child.id !== layer && !child.hidden)
    .flatMap((child) => {
      const r = rectOf(child.id);
      return r ? [{ id: child.id, r }] : [];
    });
  const at = dropIndex(
    kids.map((kid) => ({
      id: kid.id,
      mid: row ? kid.r.x + kid.r.width / 2 : kid.r.y + kid.r.height / 2,
    })),
    row ? clientX : clientY,
    layer,
  );
  const box = rectOf(into);
  if (!box) return undefined;
  const before = kids[at]?.r;
  const after = kids[at - 1]?.r;
  const thick = 2 * scale;
  const line = row
    ? {
        x: before ? before.x - thick : after ? after.right : box.x,
        y: box.y,
        w: thick,
        h: box.height,
      }
    : {
        x: box.x,
        y: before ? before.y - thick : after ? after.bottom : box.y,
        w: box.width,
        h: thick,
      };
  return {
    screen,
    parent: into,
    at,
    line: {
      x: (line.x - a.x) / scale,
      y: (line.y - a.y) / scale,
      w: line.w / scale,
      h: line.h / scale,
    },
  };
}
