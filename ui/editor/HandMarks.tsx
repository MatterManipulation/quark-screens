// The hand's marks on a frame: the chosen layer's handles, where a drag will land, and the
// words of a text layer being typed in place. Boxes are in the screen's own pixels.
import { type PointerEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import { typeNewline } from "./newline.js";

export type Box = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};
export type Handle = "e" | "s" | "se";

/** A layer's box inside its frame, in design pixels, kept current as the layout moves. */
export function useLayerBox(
  frame: HTMLElement | null,
  layer: string | undefined,
  version?: unknown,
  shared?: unknown,
): Box | undefined {
  const [box, setBox] = useState<Box | undefined>();
  const measure = useCallback(() => {
    if (!frame || !layer) return setBox(undefined);
    const target = frame.querySelector(`[data-layer="${CSS.escape(layer)}"]`);
    const art = frame.querySelector<HTMLElement>(".screens-art");
    if (!target || !art) return setBox(undefined);
    const a = art.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const scale = a.width / art.offsetWidth || 1;
    setBox((last) => {
      const next = {
        x: (t.x - a.x) / scale,
        y: (t.y - a.y) / scale,
        w: t.width / scale,
        h: t.height / scale,
      };
      return last &&
        last.x === next.x &&
        last.y === next.y &&
        last.w === next.w &&
        last.h === next.h
        ? last
        : next;
    });
  }, [frame, layer]);

  useLayoutEffect(() => {
    if (!frame || !layer) return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame, layer, measure]);

  useLayoutEffect(() => {
    void version;
    void shared;
    measure();
  }, [measure, version, shared]);

  return box;
}

export function Handles({
  box,
  onStart,
}: {
  readonly box: Box;
  readonly onStart: (handle: Handle, event: PointerEvent<HTMLElement>) => void;
}) {
  const spots: { handle: Handle; left: number; top: number; label: string }[] = [
    { handle: "e", left: box.x + box.w, top: box.y + box.h / 2, label: "Resize width" },
    { handle: "s", left: box.x + box.w / 2, top: box.y + box.h, label: "Resize height" },
    { handle: "se", left: box.x + box.w, top: box.y + box.h, label: "Resize" },
  ];
  return (
    <>
      {spots.map((spot) => (
        <span
          key={spot.handle}
          className="screens-handle"
          data-handle={spot.handle}
          aria-hidden="true"
          title={spot.label}
          style={{ left: spot.left, top: spot.top }}
          onPointerDown={(event) => {
            event.stopPropagation();
            onStart(spot.handle, event);
          }}
        />
      ))}
    </>
  );
}

export function DropLine({ line }: { readonly line: Box }) {
  return (
    <div
      className="screens-drop-line"
      style={{ left: line.x, top: line.y, width: line.w, height: line.h }}
    />
  );
}

/**
 * Words typed where they stand. The text layer underneath is hidden while this field,
 * set in the layer's own type, takes its place. Enter keeps, Shift+Enter breaks the line,
 * Escape leaves it as it was.
 */
export function TypeInPlace({
  frame,
  layer,
  box,
  text,
  onDone,
}: {
  readonly frame: HTMLElement;
  readonly layer: string;
  readonly box: Box;
  readonly text: string;
  /** The words typed (undefined when unchanged), and with Ctrl+B the chosen stretch to embolden. */
  readonly onDone: (
    text: string | undefined,
    heavy?: { readonly from: number; readonly to: number },
  ) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(text);
  const [look, setLook] = useState<React.CSSProperties>({});
  const done = useRef(false);

  useLayoutEffect(() => {
    const target = frame.querySelector<HTMLElement>(`[data-layer="${CSS.escape(layer)}"]`);
    if (!target) return;
    const style = getComputedStyle(target);
    setLook({
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fontStyle: style.fontStyle,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      textAlign: style.textAlign as React.CSSProperties["textAlign"],
      textTransform: style.textTransform as React.CSSProperties["textTransform"],
      color: style.color,
      padding: style.padding,
    });
    target.style.visibility = "hidden";
    field.current?.focus();
    field.current?.select();
    return () => {
      target.style.visibility = "";
    };
  }, [frame, layer]);

  const finish = (keep: boolean, heavy?: { readonly from: number; readonly to: number }) => {
    if (done.current) return;
    done.current = true;
    onDone(keep && value !== text ? value : undefined, heavy);
  };

  return (
    <textarea
      ref={field}
      className="screens-type-in-place"
      aria-label="Text"
      value={value}
      spellCheck={false}
      style={{ ...look, left: box.x, top: box.y, width: Math.max(box.w, 24), minHeight: box.h }}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") finish(false);
        // Ctrl or Cmd+B makes the chosen words semibold, keeps what was typed, and shows it.
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
          event.preventDefault();
          const { selectionStart: from, selectionEnd: to } = event.currentTarget;
          if (from !== to) finish(true, { from, to });
          return;
        }
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (event.shiftKey) setValue(typeNewline(event.currentTarget));
        else finish(true);
      }}
      onPointerDown={(event) => event.stopPropagation()}
    />
  );
}
