// A number as design tools edit one: drag the handle sideways to scrub, arrows ±1
// (Shift ±10), Enter keeps, Escape puts it back, a token by its name.
import { TextField, Tooltip } from "@matter/ui";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useId, useRef } from "react";
import type { TokenRef } from "../../../src/model/types.js";
import { tokenPath } from "../../../src/model/validate.js";
import { Glyph } from "../glyph.js";
import { useDraft } from "./useDraft.js";
import { clamp, isMixed, parseNumber, round, scrubNumber, stepNumber } from "./values.js";

export type NumberValue = number | TokenRef | null;

type Props<V> = {
  /** The visible name ("Gap"); also the accessible one unless `name` says more. */
  readonly label: string;
  /** The accessible name where the label alone repeats another's ("Stroke width"). */
  readonly name?: string;
  /** A letter ("W") or a glyph ("glyph:arrow-right") drawn at the field's start; without
   * one, the field is a row whose label is the handle. */
  readonly handle?: string;
  /** What sits after the field in its row (a toggle, a remove button). */
  readonly after?: ReactNode;
  /** A chosen state sets this value. */
  readonly changed?: boolean;
  readonly value: unknown;
  /** What the field edits (screen, state, layers), so an edit lands where it began. */
  readonly target: string;
  readonly placeholder?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** Shown as value × scale (opacity 0–1 as 0–100). */
  readonly scale?: number;
  /** Dimension tokens a person may type by name. */
  readonly tokens?: readonly string[];
  readonly clearable?: boolean;
  readonly id?: string;
  /** How the value shows in the field, where it isn't one number or token. */
  readonly format?: (value: unknown) => string;
  /** How typed text reads, where it isn't one number or token; `one` reads a single value. */
  readonly parse?: (text: string, one: (text: string) => NumberValue | undefined) => V | undefined;
  readonly onCommit: (value: V) => void;
};

function shownOf(value: unknown, scale: number): string {
  if (typeof value === "number") return String(round(value * scale));
  return tokenPath(value) ?? "";
}

export function NumberField<V = NumberValue>({
  label,
  name,
  handle,
  value,
  target,
  placeholder = "",
  min,
  max,
  step = 1,
  scale = 1,
  tokens = [],
  clearable = true,
  id,
  after,
  changed,
  format,
  parse,
  onCommit,
}: Props<V>) {
  const ownId = useId();
  const fieldId = id ?? ownId;
  const input = useRef<HTMLInputElement>(null);
  const scrub = useRef<{ x: number; start: number; moved: boolean } | undefined>(undefined);
  const bounds = {
    min: min === undefined ? undefined : min * scale,
    max: max === undefined ? undefined : max * scale,
  };

  const one = (text: string): NumberValue | undefined => {
    const raw = text.trim();
    if (tokens.includes(raw)) return `{${raw}}` as TokenRef;
    const parsed = parseNumber(raw);
    // Only the file's own dimension tokens, where the field takes one.
    if (parsed.kind === "token")
      return tokens.includes(tokenPath(parsed.value) ?? "") ? parsed.value : undefined;
    if (parsed.kind === "clear") return clearable ? null : undefined;
    if (parsed.kind === "invalid") return undefined;
    return round(clamp(parsed.value, bounds.min, bounds.max) / scale, 4);
  };

  const read = (text: string): V | undefined =>
    parse ? parse(text, one) : (one(text) as V | undefined);
  // Several values in one field (padding's "20 72") step and scrub as typed, not as one.
  const isSeveral = (text: string) => parse !== undefined && Array.isArray(read(text));

  const draft = useDraft(
    isMixed(value) ? "" : (format ?? ((v) => shownOf(v, scale)))(value),
    target,
    (text) => {
      const next = read(text);
      if (next !== undefined) onCommit(next);
    },
  );

  const base = (): number => {
    const typed = parseNumber(draft.text);
    if (typed.kind === "number") return typed.value;
    return typeof value === "number" ? value * scale : 0;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      // A token has no number to step from; typing one replaces it.
      if (tokenPath(draft.text.trim()) || tokens.includes(draft.text.trim())) return;
      if (isSeveral(draft.text)) return;
      const next = stepNumber(base(), event.key === "ArrowUp" ? 1 : -1, event.shiftKey, {
        step,
        ...bounds,
      });
      draft.setText(String(next));
      draft.commit();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (read(draft.text) === undefined) draft.revert();
      else draft.commit();
      event.currentTarget.select();
    } else if (event.key === "Escape") {
      draft.revert();
      // In a popover, the same Escape closes it too (the kit's, from the window); in a
      // panel it ends here.
      if (event.currentTarget.closest(".matter-menu")) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.blur();
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || isSeveral(draft.text)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    draft.onFocus();
    scrub.current = { x: event.clientX, start: base(), moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const drag = scrub.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 2) return;
    drag.moved = true;
    draft.setText(String(scrubNumber(drag.start, dx, { step, ...bounds })));
  };
  const onPointerUp = () => {
    const drag = scrub.current;
    scrub.current = undefined;
    if (!drag) return;
    // A focused field keeps editing; otherwise the scrub was its whole edit.
    if (drag.moved) {
      if (document.activeElement === input.current) draft.commit();
      else draft.onBlur();
    } else {
      input.current?.focus();
      input.current?.select();
    }
  };

  const scrubbing = {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
  };
  const isToken = tokenPath(value) !== undefined;
  const field = (
    <TextField
      ref={input}
      id={fieldId}
      size="sm"
      className="screens-num-input"
      aria-label={name ?? label}
      inputMode="decimal"
      spellCheck={false}
      autoComplete="off"
      title={isToken ? String(tokenPath(value)) : undefined}
      value={draft.text}
      placeholder={isMixed(value) ? "Mixed" : placeholder}
      onFocus={(event) => {
        draft.onFocus();
        event.currentTarget.select();
      }}
      onBlur={draft.onBlur}
      onChange={(event) => draft.setText(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
  if (handle === undefined)
    return (
      <div className="screens-insp-row" data-changed={changed || undefined}>
        <label className="screens-insp-label screens-num-scrub" htmlFor={fieldId} {...scrubbing}>
          {label}
        </label>
        <div className="screens-insp-control">
          <div className="screens-num" data-token={isToken || undefined} data-bare="">
            {field}
          </div>
          {after}
        </div>
      </div>
    );
  const glyph = handle.startsWith("glyph:") ? handle.slice(6) : undefined;
  return (
    <div
      className="screens-num"
      data-token={isToken || undefined}
      data-changed={changed || undefined}
    >
      <Tooltip label={label}>
        <span className="screens-num-handle" aria-hidden="true" {...scrubbing}>
          {glyph ? <Glyph name={glyph} size={12} /> : handle}
        </span>
      </Tooltip>
      {field}
    </div>
  );
}
