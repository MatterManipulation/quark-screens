// Inspect's marks on a frame: the hovered layer's box and size, and red lines with their
// lengths to its parent's edges, or to the picked layer when one is picked.
import "./inspect.css";
import { useLayoutEffect, useState } from "react";
import type { Box } from "../HandMarks.js";
import { between, boxesIn, px, type Span, toEdges } from "./geometry.js";

type Marks = { readonly box: Box; readonly spans: readonly Span[] };

function useMarks(frame: HTMLElement | null, hover: string, picked: string | undefined) {
  const [marks, setMarks] = useState<Marks | undefined>();
  useLayoutEffect(() => {
    if (!frame) return setMarks(undefined);
    const measure = () => {
      const hovered = boxesIn(frame, hover);
      if (!hovered) return setMarks(undefined);
      const other = picked && picked !== hover ? boxesIn(frame, picked) : undefined;
      const spans = other
        ? between(other.box, hovered.box)
        : hovered.parent
          ? toEdges(hovered.box, hovered.parent)
          : [];
      setMarks({ box: hovered.box, spans });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame, hover, picked]);
  return marks;
}

function Line({ span }: { readonly span: Span }) {
  const length = span.to - span.from;
  const style =
    span.axis === "x"
      ? { left: span.from, top: span.at, width: length }
      : { left: span.at, top: span.from, height: length };
  return (
    <span className="screens-measure-line" data-axis={span.axis} style={style}>
      <span className="screens-measure-anchor">
        <span className="screens-measure-tag">{px(length)}</span>
      </span>
    </span>
  );
}

export function Measure({
  frame,
  hover,
  picked,
}: {
  readonly frame: HTMLElement | null;
  readonly hover: string;
  readonly picked?: string;
}) {
  const marks = useMarks(frame, hover, picked);
  if (!marks) return null;
  const { box, spans } = marks;
  return (
    <div className="screens-measure" aria-hidden="true">
      <span
        className="screens-measure-box"
        style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
      >
        <span
          className="screens-measure-anchor"
          data-size={
            // Below the box, unless a line leaves its bottom edge there.
            spans.some((span) => span.axis === "y" && Math.abs(span.from - (box.y + box.h)) < 0.5)
              ? "top"
              : "bottom"
          }
        >
          <span className="screens-measure-tag">
            {px(box.w)} × {px(box.h)}
          </span>
        </span>
      </span>
      {spans.map((span) => (
        <Line key={`${span.axis}${span.from}${span.at}`} span={span} />
      ))}
    </div>
  );
}
