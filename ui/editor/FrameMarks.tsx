// The marks the board draws over a frame, each measured in it: the chosen and hovered
// layers' outlines, the chosen layer's handles, and the words of a text layer being typed.
import type { PointerEvent } from "react";
import type { Node } from "../../src/model/types.js";
import { type Box, type Handle, Handles, TypeInPlace, useLayerBox } from "./HandMarks.js";
import { type Typed, typedFields } from "./type-runs.js";

/** The chosen layer's handles, measured in its frame. */
export function SelectionHandles({
  frame,
  layer,
  version,
  shared,
  onStart,
}: {
  frame: HTMLElement | null;
  layer: string;
  version?: unknown;
  shared?: unknown;
  onStart: (handle: Handle, box: Box, event: PointerEvent<HTMLElement>) => void;
}) {
  const box = useLayerBox(frame, layer, version, shared);
  return box ? (
    <Handles box={box} onStart={(handle, event) => onStart(handle, box, event)} />
  ) : null;
}

/** The text layer being typed into, measured in its frame; what it sets when typing ends,
 * styled words kept or restyled (type-runs). */
export function TypingHere({
  frame,
  layer,
  version,
  shared,
  node,
  onDone,
}: {
  frame: HTMLElement;
  layer: string;
  version?: unknown;
  shared?: unknown;
  node: Node | undefined;
  onDone: (fields: Typed["fields"] | undefined, label: string, note?: string) => void;
}) {
  const box = useLayerBox(frame, layer, version, shared);
  const text = String(node?.text ?? "");
  return box ? (
    <TypeInPlace
      frame={frame}
      layer={layer}
      box={box}
      text={text}
      onDone={(typed, heavy) => {
        const done = typedFields(node, typed, heavy);
        onDone(done?.fields, done?.label ?? "Change words", done?.note);
      }}
    />
  ) : null;
}

export function Outline({
  frame,
  layer,
  version,
  shared,
  kind,
}: {
  frame: HTMLElement | null;
  layer: string;
  version?: unknown;
  shared?: unknown;
  kind: "selected" | "hover";
}) {
  const box = useLayerBox(frame, layer, version, shared);
  if (!box) return null;
  return (
    <div
      className={`screens-outline ${kind}`}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    />
  );
}
