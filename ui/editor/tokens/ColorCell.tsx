// One colour token's value in one mode: its swatch and hex, or the token it points at.
// Pressing it opens the picker, a field for hex or rgba, and the file's other colours
// to point at instead.
import { SearchField, Segmented, TextField, usePopoverMenu } from "@matter/ui";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { tokenPath, tokenValue } from "../../../src/model/tokens.js";
import type { Tokens } from "../../../src/model/types.js";
import { Swatch } from "../inspector/ColorField.js";
import { useDraft } from "../inspector/useDraft.js";
import {
  type ColorToken,
  colorTokens,
  colorWords,
  normalizeColor,
  sameColor,
  searchTokens,
} from "../inspector/values.js";
import { parseColor } from "./color.js";
import { Picker } from "./Picker.js";
import { AliasChip } from "./parts.js";

/** A colour's words in its cell: its hex, or how much shows through for a see-through one
 * (its swatch already shows the colour over a checker). */
function ownWords(value: string): string {
  const rgba = parseColor(value);
  if (rgba && rgba.a < 1) return `${Math.round(rgba.a * 100)}%`;
  return colorWords(value);
}

type Props = {
  readonly name: string;
  /** The mode this cell edits, or undefined for one value in every mode. */
  readonly mode: string | undefined;
  readonly own: unknown;
  readonly tokens: Tokens;
  /** Tokens it may not point at: itself and those that point at it. */
  readonly loops: ReadonlySet<string>;
  readonly label: (path: string) => string;
  readonly onCommit: (value: string) => void;
};

export function ColorCell({ name, mode, own, tokens, loops, label, onCommit }: Props) {
  const menu = usePopoverMenu();
  const shownMode = mode ?? tokens.modes[0] ?? "";
  const alias = tokenPath(own);
  const resolved = String(tokenValue(tokens, name, shownMode) ?? "");
  const where = mode ? ` in ${mode}` : "";
  const words = alias ? label(alias) : ownWords(resolved);
  // One value for every mode may still point at a token that differs by mode.
  const values = Object.fromEntries(
    tokens.modes.map((item) => [item, String(tokenValue(tokens, name, item) ?? "transparent")]),
  );
  const swatch = (
    <Swatch
      shown={
        mode
          ? { kind: "raw", value: resolved || "transparent" }
          : { kind: "token", path: name, values }
      }
      modes={tokens.modes}
    />
  );
  return (
    <span ref={menu.wrap} className="matter-menu-field screens-tok-cell">
      <button
        ref={menu.trigger}
        type="button"
        className="screens-tok-value"
        aria-label={`${name}${where}: ${alias ? `points at ${alias}` : words}`}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        title={alias ? `{${alias}}` : resolved}
        onClick={() => menu.setOpen(!menu.open)}
      >
        {alias ? (
          <AliasChip paint={swatch}>{words}</AliasChip>
        ) : (
          <>
            {swatch}
            <span className="screens-tok-words" data-mono="">
              {words}
            </span>
          </>
        )}
      </button>
      {menu.open && (
        <ColorPopover
          name={name}
          where={where}
          resolved={resolved}
          alias={alias}
          tokens={tokens}
          mode={shownMode}
          loops={loops}
          label={label}
          menu={menu}
          onCommit={onCommit}
        />
      )}
    </span>
  );
}

function ColorPopover({
  name,
  where,
  resolved,
  alias,
  tokens,
  mode,
  loops,
  label,
  menu,
  onCommit,
}: {
  name: string;
  where: string;
  resolved: string;
  alias: string | undefined;
  tokens: Tokens;
  mode: string;
  loops: ReadonlySet<string>;
  label: (path: string) => string;
  menu: ReturnType<typeof usePopoverMenu>;
  onCommit: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"own" | "token">(alias ? "token" : "own");
  const all = useMemo(
    () => colorTokens(tokens).filter((token) => !loops.has(token.name)),
    [tokens, loops],
  );
  const list = searchTokens(all, query);
  const typed = normalizeColor(resolved)?.startsWith("#") ? `#${colorWords(resolved)}` : resolved;
  const draft = useDraft(typed, `${name}/${mode}`, (text) => {
    const next = normalizeColor(text);
    if (next && (alias || !sameColor(next, resolved))) onCommit(next);
  });
  const title = `${name}${where}`;
  const valueField = useRef<HTMLInputElement>(null);

  // An own colour opens on its value; a pointing one on the token it points at.
  useEffect(() => {
    if (view !== "own") return;
    const frame = requestAnimationFrame(() => valueField.current?.select());
    return () => cancelAnimationFrame(frame);
  }, [view]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const inField = (event.target as HTMLElement).closest("input, [role=slider]");
    if (event.key === "ArrowDown" && (event.target as HTMLElement).closest("input")) {
      event.preventDefault();
      event.currentTarget.querySelector<HTMLElement>("[role=option]")?.focus();
      return;
    }
    if (event.key === "Tab" || inField) return;
    menu.onKeyDown(event);
  };

  const pick = (token: ColorToken) => {
    if (token.name !== alias) onCommit(token.ref);
    menu.close();
  };

  return (
    <div
      role="dialog"
      aria-label={title}
      className="matter-menu screens-pop screens-tok-pop"
      onKeyDown={onKeyDown}
    >
      <p className="screens-tok-pop-title">{title}</p>
      {all.length > 0 && (
        <Segmented
          label="Value"
          className="screens-tok-pop-views"
          value={view}
          options={[
            { value: "own", label: "Colour" },
            { value: "token", label: "Token" },
          ]}
          onChange={(next) => setView(next === "token" ? "token" : "own")}
        />
      )}
      {view === "own" ? (
        <>
          <Picker value={resolved} label={title} onPick={onCommit} />
          <div className="screens-color-edit">
            <Swatch shown={{ kind: "raw", value: resolved || "transparent" }} modes={[]} large />
            <TextField
              ref={valueField}
              size="sm"
              mono
              className="screens-color-value"
              aria-label={`${title}: hex or rgba`}
              placeholder="Hex or rgba"
              spellCheck={false}
              autoComplete="off"
              value={draft.text}
              onFocus={draft.onFocus}
              onBlur={draft.onBlur}
              onChange={(event) => draft.setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  draft.commit();
                } else if (event.key === "Escape") {
                  // What was typed goes back, and the same Escape closes the picker.
                  draft.revert();
                }
              }}
            />
          </div>
          {alias && (
            <p className="screens-tok-pop-note">
              Points at <AliasChip>{label(alias)}</AliasChip>. A colour here gives it its own.
            </p>
          )}
        </>
      ) : (
        <>
          {all.length > 6 && (
            <SearchField
              label="Search colours"
              value={query}
              onValue={setQuery}
              className="screens-pop-search"
            />
          )}
          <div className="screens-color-list" role="listbox" aria-label="Point at a colour">
            {list.map((token) => (
              <button
                key={token.name}
                type="button"
                role="option"
                aria-selected={token.name === alias}
                className="screens-color-option"
                onClick={() => pick(token)}
              >
                <Swatch
                  shown={{ kind: "token", path: token.name, values: token.values }}
                  modes={tokens.modes}
                />
                <span className="screens-color-option-name">{label(token.name)}</span>
                <span className="screens-color-option-value">
                  {colorWords(token.values[mode] ?? "")}
                </span>
              </button>
            ))}
            {list.length === 0 && <p className="screens-pop-empty">No colour matches.</p>}
          </div>
        </>
      )}
    </div>
  );
}
