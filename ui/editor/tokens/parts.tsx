// Small pieces the token rows share: the chip a pointing value shows, and a text cell
// that keeps what is typed only when it is a value the token's type takes.
import { TextField } from "@matter/ui";
import type { ReactNode } from "react";
import { tokenPath } from "../../../src/model/tokens.js";
import type { TokenType, TokenValue } from "../../../src/model/types.js";
import { tokenValueProblem } from "../../../src/model/validate.js";
import { useDraft } from "../inspector/useDraft.js";

/** A value that points at another token, `{color.text}`, read as that token's name. */
export function AliasChip({ paint, children }: { paint?: ReactNode; children: ReactNode }) {
  return (
    <span className="screens-tok-alias">
      {paint}
      <span className="screens-tok-alias-words">{children}</span>
    </span>
  );
}

/** What a typed value is, for a number-like or text token; undefined when it isn't one. */
export function readTyped(type: TokenType, text: string): TokenValue | undefined {
  const raw = text.trim();
  if (!raw) return undefined;
  const ref = raw.startsWith("{") ? raw : undefined;
  if (ref && tokenPath(ref)) return ref;
  const value =
    type === "dimension" || type === "number" || type === "fontWeight"
      ? Number(raw.replace(/px$/i, ""))
      : raw;
  return tokenValueProblem(type, value) ? undefined : value;
}

export function shownText(value: unknown): string {
  if (value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

type TextCellProps = {
  readonly type: TokenType;
  readonly value: TokenValue | undefined;
  /** Says which token and mode, for assistive technology. */
  readonly label: string;
  readonly target: string;
  readonly mono?: boolean;
  readonly onCommit: (value: TokenValue) => void;
};

/** A number, weight, font name or shadow typed in place; arrows step a number. */
export function TextCell({ type, value, label, target, mono, onCommit }: TextCellProps) {
  const shown = shownText(value);
  const draft = useDraft(shown, target, (text) => {
    const next = readTyped(type, text);
    if (next !== undefined && next !== value) onCommit(next);
  });
  const numeric = type === "dimension" || type === "number" || type === "fontWeight";
  const alias = tokenPath(value) !== undefined;
  return (
    <TextField
      size="sm"
      mono={mono || numeric}
      className="screens-tok-input"
      data-alias={alias || undefined}
      aria-label={label}
      inputMode={numeric ? "decimal" : undefined}
      spellCheck={false}
      autoComplete="off"
      value={draft.text}
      onFocus={(event) => {
        draft.onFocus();
        event.currentTarget.select();
      }}
      onBlur={draft.onBlur}
      onChange={(event) => draft.setText(event.target.value)}
      onKeyDown={(event) => {
        const step = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
        if (step && numeric && typeof value === "number") {
          event.preventDefault();
          const by = (type === "fontWeight" ? 100 : 1) * (event.shiftKey ? 10 : 1);
          const next = Math.round((value + step * by) * 100) / 100;
          draft.setText(String(next));
          draft.commit();
        } else if (event.key === "Enter") {
          event.preventDefault();
          if (readTyped(type, draft.text) === undefined) draft.revert();
          else draft.commit();
          event.currentTarget.select();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          draft.revert();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
