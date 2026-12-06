// What the Export panel says, worked out from the design alone: what a code packet holds,
// and the still's pixel size. The Versions to export from read as in Versions (../versions/words).
import { pictureIds } from "../../../src/model/picture-modes.js";
import type { DesignFile, Screen } from "../../../src/model/types.js";

/** Whether a layer draws one of the file's pictures; pinned references stay out of the packet. */
function drawsPictures(doc: DesignFile): boolean {
  const ids = Object.keys(doc.assets ?? {});
  if (!ids.length) return false;
  const drawn = new Set<string>();
  // Every `src` in the screens and components: one picture, or one per mode.
  JSON.stringify([doc.pages, doc.components ?? {}], (key, value: unknown) => {
    if (key === "src") for (const id of pictureIds(value)) drawn.add(id);
    return value;
  });
  return ids.some((id) => drawn.has(id));
}

export type InsideRow = { readonly name: string; readonly holds: string };

/** The packet's folders and files, each with what it holds, in one short line. */
export function insideRows(doc: DesignFile): readonly InsideRow[] {
  const modes = doc.tokens.modes;
  const pictures = drawsPictures(doc);
  return [
    { name: "README.md", holds: "How to run it, and what your app supplies" },
    { name: "app/", holds: "A React app: each screen with its states, and the flow" },
    {
      name: "tokens/",
      holds: `Tokens for CSS, Android and iOS${modes.length > 1 ? `, ${modes.join(" and ")}` : ""}`,
    },
    { name: "assets/", holds: pictures ? "Pictures and fonts" : "Fonts" },
    ...((doc.journeys?.length ?? 0) > 0 ? [{ name: "tests/", holds: "Journeys as tests" }] : []),
    { name: "spec.json", holds: "Layout and flow for native teams" },
  ];
}

/** "780 × 1688 px": what a still at this scale measures. */
export function stillSize(screen: Pick<Screen, "w" | "h">, scale: number): string {
  if (screen.h === "hug") return `${screen.w * scale} px wide`;
  return `${screen.w * scale} × ${screen.h * scale} px`;
}
