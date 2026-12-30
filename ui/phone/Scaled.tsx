// A screen drawn at a scale, its box taking the scaled room: a transform, so its words break
// where the design's do whatever the phone's width.
import { type ReactNode, useRef } from "react";
import { useHeight } from "../play/useFit.js";

/** A height to hold until a screen that grows with its content is measured. */
const HUG_GUESS = 900;

export function Scaled({
  w,
  h,
  scale,
  over,
  children,
}: {
  readonly w: number;
  readonly h: number | "hug";
  readonly scale: number;
  /** Over the screen at the phone's own size: its notes. */
  readonly over?: ReactNode;
  readonly children: ReactNode;
}) {
  const drawn = useRef<HTMLDivElement>(null);
  const measured = useHeight(drawn, h);
  const height = h === "hug" ? measured || HUG_GUESS : h;
  return (
    <div className="screens-scaled" style={{ width: w * scale, height: height * scale }}>
      <div ref={drawn} style={{ width: w, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
        {children}
      </div>
      {over}
    </div>
  );
}
