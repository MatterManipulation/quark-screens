// A colour picked by eye: saturation and brightness in a field, hue and opacity on two
// strips. A drag shows as it goes and is kept once, when the pointer lets go; each arrow
// press is kept as it lands.
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { formatColor, type Hsva, hsvToRgb, parseColor, pickerPaint, rgbToHsv } from "./color.js";

type Props = {
  /** The colour as written (hex or rgba); something else shows grey and picks fresh. */
  readonly value: string;
  readonly label: string;
  readonly onPick: (color: string) => void;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function hsvOf(value: string): Hsva {
  const rgb = parseColor(value);
  return rgb ? rgbToHsv(rgb) : { h: 0, s: 0, v: 0.53, a: 1 };
}

export function Picker({ value, label, onPick }: Props) {
  const [hsv, setHsv] = useState<Hsva>(() => hsvOf(value));
  const dragging = useRef(false);
  // A grey or black has no hue of its own: keep the one the person was on.
  useEffect(() => {
    if (dragging.current) return;
    setHsv((current) => {
      const next = hsvOf(value);
      if (formatColor(hsvToRgb(current)) === formatColor(hsvToRgb(next))) return current;
      return next.s === 0 || next.v === 0 ? { ...next, h: current.h } : next;
    });
  }, [value]);

  const keep = (next: Hsva) => {
    const color = formatColor(hsvToRgb(next));
    if (parseColor(value) && formatColor(hsvToRgb(hsvOf(value))) === color) return;
    onPick(color);
  };

  const drag =
    (read: (x: number, y: number) => Partial<Hsva>) => (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const box = event.currentTarget.getBoundingClientRect();
      const at = (e: { clientX: number; clientY: number }) =>
        read(
          clamp01((e.clientX - box.left) / box.width),
          clamp01((e.clientY - box.top) / box.height),
        );
      const element = event.currentTarget;
      element.setPointerCapture(event.pointerId);
      element.focus();
      dragging.current = true;
      let latest = { ...hsv, ...at(event) };
      setHsv(latest);
      const move = (e: globalThis.PointerEvent) => {
        latest = { ...latest, ...at(e) };
        setHsv(latest);
      };
      const end = () => {
        dragging.current = false;
        element.removeEventListener("pointermove", move);
        element.removeEventListener("pointerup", end);
        element.removeEventListener("pointercancel", end);
        keep(latest);
      };
      element.addEventListener("pointermove", move);
      element.addEventListener("pointerup", end);
      element.addEventListener("pointercancel", end);
    };

  const keys =
    (step: (dx: number, dy: number, big: boolean) => Partial<Hsva>) =>
    (event: KeyboardEvent<HTMLDivElement>) => {
      const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const dy = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (!dx && !dy) return;
      event.preventDefault();
      event.stopPropagation();
      const next = { ...hsv, ...step(dx, dy, event.shiftKey) };
      setHsv(next);
      keep(next);
    };

  const rgb = hsvToRgb(hsv);
  const percent = (part: number) => `${Math.round(part * 100)}%`;
  return (
    <div className="screens-picker">
      <div
        className="screens-picker-field"
        role="slider"
        tabIndex={0}
        aria-label={`${label}: saturation and brightness`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.v * 100)}
        aria-valuetext={`Saturation ${percent(hsv.s)}, brightness ${percent(hsv.v)}`}
        style={{ background: pickerPaint.field(hsv.h) }}
        onPointerDown={drag((x, y) => ({ s: x, v: 1 - y }))}
        onKeyDown={keys((dx, dy, big) => ({
          s: clamp01(hsv.s + dx * (big ? 0.1 : 0.01)),
          v: clamp01(hsv.v - dy * (big ? 0.1 : 0.01)),
        }))}
      >
        <span
          className="screens-picker-knob"
          style={{
            left: percent(hsv.s),
            top: percent(1 - hsv.v),
            background: formatColor({ ...rgb, a: 1 }),
          }}
        />
      </div>
      <div
        className="screens-picker-strip"
        role="slider"
        tabIndex={0}
        aria-label={`${label}: hue`}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        style={{ background: pickerPaint.hues() }}
        onPointerDown={drag((x) => ({ h: x * 360 }))}
        onKeyDown={keys((dx, dy, big) => ({
          h: (hsv.h + (dx || -dy) * (big ? 15 : 1) + 360) % 360,
        }))}
      >
        <span
          className="screens-picker-knob"
          style={{ left: `${(hsv.h / 360) * 100}%`, background: pickerPaint.hueAt(hsv.h) }}
        />
      </div>
      <div
        className="screens-picker-strip"
        data-alpha=""
        role="slider"
        tabIndex={0}
        aria-label={`${label}: opacity`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.a * 100)}
        aria-valuetext={percent(hsv.a)}
        onPointerDown={drag((x) => ({ a: Math.round(x * 100) / 100 }))}
        onKeyDown={keys((dx, dy, big) => ({
          a: clamp01(Math.round((hsv.a + (dx || -dy) * (big ? 0.1 : 0.01)) * 100) / 100),
        }))}
      >
        <span className="screens-picker-paint" style={{ background: pickerPaint.alpha(rgb) }} />
        <span
          className="screens-picker-knob"
          style={{ left: percent(hsv.a), background: formatColor(rgb) }}
        />
      </div>
    </div>
  );
}
