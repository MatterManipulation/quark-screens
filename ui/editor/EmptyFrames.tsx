// A quiet dashed outline on each empty frame with no paint, so a new frame can be seen
// and picked. It lives on the board only: pictures, Try it and the card never draw it.
import type { Node } from "../../src/model/types.js";
import { useLayerBox } from "./HandMarks.js";

/** A frame that grows or fills is deliberate space (a spacer), not a frame waiting for layers. */
const spacer = (node: Node) => node.grow !== undefined || node.w === "fill" || node.h === "fill";

/** Frames that hold nothing and paint nothing (at most a few dozen per screen). */
export function emptyFrames(tree: Node, most = 40): readonly string[] {
  const found: string[] = [];
  const visit = (node: Node, root: boolean) => {
    if (found.length >= most || node.hidden === true) return;
    const kids = node.children ?? [];
    if (
      !root &&
      node.type === "frame" &&
      kids.length === 0 &&
      !node.fill &&
      !node.stroke &&
      !spacer(node)
    )
      found.push(node.id);
    for (const child of kids) visit(child, false);
  };
  visit(tree, true);
  return found;
}

function Mark({
  frame,
  layer,
  version,
  shared,
}: {
  frame: HTMLElement;
  layer: string;
  version: Node;
  shared?: unknown;
}) {
  const box = useLayerBox(frame, layer, version, shared);
  if (!box) return null;
  return (
    <div
      className="screens-empty-frame"
      aria-hidden="true"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    />
  );
}

export function EmptyFrames({
  frame,
  tree,
  shared,
}: {
  frame: HTMLElement | null;
  tree: Node;
  shared?: unknown;
}) {
  if (!frame) return null;
  return (
    <>
      {emptyFrames(tree).map((id) => (
        <Mark key={id} frame={frame} layer={id} version={tree} shared={shared} />
      ))}
    </>
  );
}
