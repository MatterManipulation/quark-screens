// A specimen scaled down to the room its cell has, never cropped and never scrolled:
// fixed/fill-width specimens scale to fit their cell's width, `hugW` atoms hug their real content
// width, and an optional `maxHeight` budget scales a very tall specimen down whole instead of
// clipping it.
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";

type Fit = {
  readonly scale: number;
  readonly width?: number;
  readonly height?: number;
  /** Scaled to the height budget (the box then carries an explicit, narrower width). */
  readonly heightBound?: boolean;
};

export function SpecimenFit({
  width,
  hugW = false,
  maxHeight,
  children,
}: {
  /** The specimen screen's own width, in design px (0 when `hugW` is true). */
  readonly width: number;
  /** Hug intrinsic content width via CSS `width: fit-content` (atoms like Buttons & chips). */
  readonly hugW?: boolean;
  /** Tallest the specimen may stand (px); a taller one scales down whole, never cropped. */
  readonly maxHeight?: number;
  readonly children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>({ scale: 1 });
  const fitRef = useRef(fit);
  fitRef.current = fit;

  useLayoutEffect(() => {
    const outer = box.current;
    const inner = art.current;
    if (!outer || !inner) return;
    const measure = () => {
      const naturalW = hugW ? inner.scrollWidth || inner.offsetWidth : width;
      const naturalH = inner.offsetHeight;
      const last = fitRef.current;
      let room = outer.clientWidth;
      // Held to the height budget, the box has an explicit width: it only says the room is
      // narrower when the box comes out narrower than that width.
      if (last.heightBound && last.width !== undefined && room >= last.width - 1) {
        room = Number.POSITIVE_INFINITY;
      }
      const byWidth = naturalW > 0 && room > 0 && room < naturalW ? room / naturalW : 1;
      const byHeight =
        maxHeight !== undefined && maxHeight > 0 && naturalH > maxHeight ? maxHeight / naturalH : 1;
      const scale = Math.min(byWidth, byHeight);
      const heightBound = byHeight < 1 && byHeight <= byWidth;
      // Held to its cell, the box asks for its natural width (its style caps it at the cell's),
      // so it hears when the cell grows again.
      const scaledWidth = heightBound ? naturalW * scale : scale < 1 && hugW ? naturalW : undefined;
      const height = scale < 1 ? naturalH * scale : undefined;
      setFit((prev) =>
        prev.scale === scale &&
        prev.width === scaledWidth &&
        prev.height === height &&
        Boolean(prev.heightBound) === heightBound
          ? prev
          : { scale, width: scaledWidth, height, ...(heightBound && { heightBound }) },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [width, hugW, maxHeight]);

  const scaled = fit.scale < 1;
  const boxStyle: CSSProperties | undefined = hugW
    ? scaled
      ? { width: fit.width, height: fit.height }
      : undefined
    : {
        width: fit.width ?? width,
        ...(scaled && { height: fit.height }),
      };
  const innerStyle: CSSProperties | undefined = hugW
    ? scaled
      ? { transform: `scale(${fit.scale})` }
      : undefined
    : { width, ...(scaled && { transform: `scale(${fit.scale})` }) };

  return (
    <div
      ref={box}
      className="screens-specimen-art"
      data-hug-w={hugW ? "" : undefined}
      data-fit={scaled ? "scaled" : undefined}
      style={boxStyle}
    >
      <div ref={art} className="screens-specimen-art-inner" style={innerStyle}>
        {children}
      </div>
    </div>
  );
}
