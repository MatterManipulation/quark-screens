// A colour value: its swatch (both modes, side by side, for a token) and its name or hex.
// Pressing it opens the file's colours to pick from, a field for hex or rgba, and the
// way between the two: Detach a token to its value, or use a token a raw colour matches.
import { Button, SearchField, TextField, usePopoverMenu } from "@matter/ui";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Tokens } from "../../../src/model/types.js";
import { useDraft } from "./useDraft.js";
import {
  type ColorShown,
  type ColorToken,
  colorShown,
  colorTokens,
  colorWords,
  isMixed,
  matchingTokens,
  normalizeColor,
  sameColor,
  searchTokens,
  tokenLabel,
} from "./values.js";

/** A colour as itself: a token's modes side by side, over a checker for see-through paint. */
export function Swatch({
  shown,
  modes,
  large,
}: {
  shown: ColorShown | "mixed";
  modes: readonly string[];
  large?: boolean;
}) {
  let paint: string | undefined;
  if (shown !== "mixed") {
    if (shown.kind === "token") {
      const [a, b] = modes.map((mode) => shown.values[mode] ?? "transparent");
      paint = b && b !== a ? `linear-gradient(90deg, ${a} 50%, ${b} 50%)` : a;
    } else if (shown.kind !== "none") paint = shown.value;
  }
  return (
    <span className="screens-swatch" data-large={large || undefined} aria-hidden="true">
      {paint && <span className="screens-swatch-paint" style={{ background: paint }} />}
      {shown === "mixed" && <span className="screens-swatch-mixed" />}
    </span>
  );
}

function wordsOf(shown: ColorShown): string {
  if (shown.kind === "token") return tokenLabel(shown.path);
  if (shown.kind === "gradient") return "Gradient";
  if (shown.kind === "raw") return colorWords(shown.value);
  return "None";
}

type Props = {
  readonly label: string;
  readonly value: unknown;
  readonly tokens: Tokens;
  readonly mode: string;
  readonly target: string;
  /** A fill also takes a gradient typed in its field. */
  readonly gradient?: boolean;
  /** What no colour means here ("As the layer" for words that take the layer's). */
  readonly none?: string;
  readonly onCommit: (value: string) => void;
};

export function ColorField({
  label,
  value,
  tokens,
  mode,
  target,
  gradient,
  none,
  onCommit,
}: Props) {
  const menu = usePopoverMenu();
  const mixed = isMixed(value);
  const shown = mixed ? undefined : colorShown(value, tokens);
  const words = !shown ? "Mixed" : shown.kind === "none" && none ? none : wordsOf(shown);
  return (
    <span ref={menu.wrap} className="matter-menu-field screens-color">
      <button
        ref={menu.trigger}
        type="button"
        className="screens-color-button"
        aria-label={`${label}: ${words}`}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        title={shown?.kind === "token" ? shown.path : undefined}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <Swatch shown={shown ?? "mixed"} modes={tokens.modes} />
        <span className="screens-color-words" data-plain={shown?.kind === "raw" ? undefined : ""}>
          {words}
        </span>
      </button>
      {menu.open && (
        <ColorPopover
          label={label}
          value={mixed ? undefined : value}
          shown={shown}
          tokens={tokens}
          mode={mode}
          target={target}
          gradient={gradient === true}
          menu={menu}
          onCommit={onCommit}
        />
      )}
    </span>
  );
}

function ColorPopover({
  label,
  value,
  shown,
  tokens,
  mode,
  target,
  gradient,
  menu,
  onCommit,
}: {
  label: string;
  value: unknown;
  shown: ColorShown | undefined;
  tokens: Tokens;
  mode: string;
  target: string;
  gradient: boolean;
  menu: ReturnType<typeof usePopoverMenu>;
  onCommit: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const all = useMemo(() => colorTokens(tokens), [tokens]);
  const list = searchTokens(all, query);
  const valueField = useRef<HTMLInputElement>(null);
  const current = shown?.kind === "token" ? shown.path : undefined;
  const resolved =
    shown?.kind === "token" ? shown.values[mode] : shown?.kind === "raw" ? shown.value : "";
  const matches = shown?.kind === "raw" ? matchingTokens(all, shown.value, mode).slice(0, 3) : [];

  // Hex reads as the list does (#FFFFFF); other colours as written.
  const typed =
    resolved && normalizeColor(resolved)?.startsWith("#")
      ? `#${colorWords(resolved)}`
      : (resolved ?? "");
  const draft = useDraft(typed, target, (text) => {
    const next =
      normalizeColor(text) ?? (gradient && /gradient\(/i.test(text) ? text.trim() : undefined);
    if (next && !sameColor(next, value)) onCommit(next);
  });

  // A raw colour opens on its value; a token on its row (usePopoverMenu focuses that).
  useEffect(() => {
    if (shown?.kind === "token") return;
    const frame = requestAnimationFrame(() => valueField.current?.select());
    return () => cancelAnimationFrame(frame);
  }, [shown?.kind]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Escape closes the picker and nothing more: the layer stays picked.
    if (event.key === "Escape") {
      if (!event.defaultPrevented) menu.close();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const inField = (event.target as HTMLElement).closest("input");
    if (event.key === "ArrowDown" && inField) {
      event.preventDefault();
      event.currentTarget.querySelector<HTMLElement>("[role=option]")?.focus();
      return;
    }
    if (event.key === "Tab" || inField) return;
    menu.onKeyDown(event);
  };

  const pick = (token: ColorToken) => {
    if (token.ref !== value) onCommit(token.ref);
    menu.close();
  };

  return (
    <div
      role="dialog"
      aria-label={label}
      className="matter-menu screens-pop screens-color-pop"
      onKeyDown={onKeyDown}
    >
      <div className="screens-color-edit">
        <Swatch shown={shown ?? "mixed"} modes={tokens.modes} large />
        <TextField
          ref={valueField}
          size="sm"
          mono
          className="screens-color-value"
          aria-label={`${label} value`}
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
              menu.close();
            } else if (event.key === "Escape") {
              // What was typed goes back, and the same Escape closes the picker.
              draft.revert();
            }
          }}
        />
      </div>
      {current && (
        <div className="screens-color-note">
          <span className="screens-color-note-words">From {tokenLabel(current)}</span>
          <Button
            size="sm"
            variant="ghost"
            className="screens-insp-text-button"
            onClick={() => resolved && onCommit(resolved)}
          >
            Detach
          </Button>
        </div>
      )}
      {matches.length > 0 && (
        <div className="screens-color-note">
          <span className="screens-color-note-words">Use a token</span>
          {matches.map((token) => (
            <Button
              key={token.name}
              size="sm"
              variant="ghost"
              className="screens-insp-text-button"
              aria-label={`Use ${tokenLabel(token.name)}`}
              onClick={() => pick(token)}
            >
              {tokenLabel(token.name)}
            </Button>
          ))}
        </div>
      )}
      {all.length > 0 && (
        <>
          {all.length > 6 && (
            <SearchField
              label="Search colours"
              value={query}
              onValue={setQuery}
              className="screens-pop-search"
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const [only, more] = list;
                if (only && !more) pick(only);
                else
                  event.currentTarget
                    .closest("[role=dialog]")
                    ?.querySelector<HTMLElement>("[role=option]")
                    ?.focus();
              }}
            />
          )}
          <div className="screens-color-list" role="listbox" aria-label="Colour tokens">
            {list.map((token) => (
              <button
                key={token.name}
                type="button"
                role="option"
                aria-selected={token.name === current}
                className="screens-color-option"
                onClick={() => pick(token)}
              >
                <Swatch
                  shown={{ kind: "token", path: token.name, values: token.values }}
                  modes={tokens.modes}
                />
                <span className="screens-color-option-name">{tokenLabel(token.name)}</span>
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
