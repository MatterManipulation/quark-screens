// A screen copied with `from` takes its source's links, pointing at the copy's own layers
// and states. A link whose layer or state the copy doesn't have stays behind, and so does
// one on a layer whose ID was made up in this batch: it only shares its name by chance.
import { drawnTree } from "./components.js";
import { findNode } from "./states.js";
import type { DesignFile, Link, Screen } from "./types.js";

const hasState = (screen: Screen, state: string | undefined) =>
  state === undefined || (screen.states ?? []).some((item) => item.id === state);

/** The source's links rewritten for the copy; `made` holds the IDs made up for the copy's layers. */
export function copiedLinks(
  file: Pick<DesignFile, "components" | "links">,
  source: Screen,
  copy: Screen,
  made: (layer: string) => boolean,
): readonly Link[] {
  return (file.links ?? []).flatMap((link): Link[] => {
    if (link.from.screen !== source.id || !hasState(copy, link.from.state)) return [];
    const layer = link.from.layer;
    if (
      layer !== undefined &&
      (made(layer) || !findNode(drawnTree(file, copy, link.from.state), layer))
    )
      return [];
    const to = link.to;
    // A link within the source (to one of its states) stays within the copy, when it can.
    const inside =
      typeof to === "object" && to !== null && to.screen === source.id && hasState(copy, to.state);
    return [
      {
        ...link,
        from: { ...link.from, screen: copy.id },
        ...(inside && { to: { ...to, screen: copy.id } }),
      },
    ];
  });
}
