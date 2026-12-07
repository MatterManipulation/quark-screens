// A colour value: its swatch (both modes, side by side, for a token) and its name or hex.
// Pressing it opens the file's colours to pick from, a field for hex or rgba, and the
// way between the two: Detach a token to its value, or use a token a raw colour matches.
import { Button, MenuField, SearchField, Segmented, TextField, usePopoverMenu } from "@matter/ui";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { starterPaint } from "../../../src/model/paint.js";
import type { Tokens } from "../../../src/model/types.js";
import { Glyph } from "../glyph.js";
import {
  defaultGradient,
  formatGradient,
  type GradientKind,
  type ParsedGradient,
  parseGradient,
  radialOrigins,
  resolveGradientCss,
} from "./gradient.js";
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
  tokens,
  mode,
  large,
}: {
  shown: ColorShown | "mixed";
  modes: readonly string[];
  tokens?: Tokens;
  mode?: string;
  large?: boolean;
}) {
  let paint: string | undefined;
  if (shown !== "mixed") {
    if (shown.kind === "token") {
      const [a, b] = modes.map((m) => shown.values[m] ?? "transparent");
      paint = b && b !== a ? `linear-gradient(90deg, ${a} 50%, ${b} 50%)` : a;
    } else if (shown.kind === "gradient") {
      paint = tokens && mode ? resolveGradientCss(shown.value, tokens, mode) : shown.value;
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
        <Swatch shown={shown ?? "mixed"} modes={tokens.modes} tokens={tokens} mode={mode} />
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
  const parsed = useMemo(() => (gradient ? parseGradient(value) : undefined), [gradient, value]);
  const hasParsed = parsed !== undefined;
  const [tab, setTab] = useState<"solid" | "gradient">(hasParsed ? "gradient" : "solid");
  const [activeStop, setActiveStop] = useState(0);
  useEffect(() => {
    setTab(hasParsed ? "gradient" : "solid");
    setActiveStop(0);
  }, [target, hasParsed]);
  const all = useMemo(() => colorTokens(tokens), [tokens]);
  const list = searchTokens(all, query);
  const valueField = useRef<HTMLInputElement>(null);
  const current =
    tab === "gradient" && parsed
      ? (() => {
          const stopColor = parsed.stops[Math.min(activeStop, parsed.stops.length - 1)]?.color;
          const m = stopColor ? /^\{(.+)\}$/.exec(stopColor) : undefined;
          return m?.[1];
        })()
      : shown?.kind === "token"
        ? shown.path
        : undefined;
  const resolved =
    shown?.kind === "token" ? shown.values[mode] : shown?.kind === "raw" ? shown.value : "";
  const matches =
    tab === "solid" && shown?.kind === "raw"
      ? matchingTokens(all, shown.value, mode).slice(0, 3)
      : [];

  const commitGradient = (next: ParsedGradient) => {
    onCommit(formatGradient(next));
  };

  const switchTab = (next: string) => {
    if (next === "gradient") {
      setTab("gradient");
      if (!parsed) {
        const seed = defaultGradient(typeof value === "string" ? value : undefined, tokens);
        setActiveStop(0);
        commitGradient(seed);
      }
    } else {
      setTab("solid");
      if (parsed) {
        const first = parsed.stops[0]?.color;
        if (first) onCommit(first);
      }
    }
  };

  const stopIdx = parsed ? Math.min(activeStop, parsed.stops.length - 1) : 0;
  const active = parsed?.stops[stopIdx];

  const angleDraft = useDraft(
    parsed ? String(parsed.angle) : "135",
    `${target}:angle:${parsed?.angle ?? ""}`,
    (text) => {
      if (!parsed) return;
      const n = Number(text.trim());
      if (Number.isFinite(n)) commitGradient({ ...parsed, angle: n });
    },
  );

  const pctDraft = useDraft(
    active ? String(active.at) : "0",
    `${target}:pct:${stopIdx}:${active?.at ?? ""}`,
    (text) => {
      if (!parsed || !active) return;
      const n = Number(text.trim());
      if (!Number.isFinite(n)) return;
      const at = Math.max(0, Math.min(100, Math.round(n)));
      const tagged = parsed.stops.map((s, i) => ({
        stop: i === stopIdx ? { ...s, at } : s,
        moved: i === stopIdx,
      }));
      tagged.sort((a, b) => a.stop.at - b.stop.at);
      const nextIdx = tagged.findIndex((item) => item.moved);
      setActiveStop(Math.max(nextIdx, 0));
      commitGradient({ ...parsed, stops: tagged.map((item) => item.stop) });
    },
  );

  // Hex reads as the list does (#FFFFFF); other colours as written.
  const typed =
    tab === "gradient" && active
      ? active.color
      : resolved && normalizeColor(resolved)?.startsWith("#")
        ? `#${colorWords(resolved)}`
        : (resolved ?? "");
  const draft = useDraft(typed, `${target}:${tab}:${stopIdx}`, (text) => {
    if (tab === "gradient" && parsed && active) {
      const clean = text.trim();
      const nextColor = /^\{[a-zA-Z0-9._-]+\}$/.test(clean)
        ? clean
        : (normalizeColor(clean) ?? undefined);
      if (nextColor && nextColor !== active.color) {
        commitGradient({
          ...parsed,
          stops: parsed.stops.map((s, i) => (i === stopIdx ? { ...s, color: nextColor } : s)),
        });
      }
      return;
    }
    const next =
      normalizeColor(text) ?? (gradient && /gradient\(/i.test(text) ? text.trim() : undefined);
    if (next && !sameColor(next, value)) onCommit(next);
  });

  // A raw colour opens on its value; a token on its row (usePopoverMenu focuses that).
  useEffect(() => {
    if (tab === "gradient" || shown?.kind === "token") return;
    const frame = requestAnimationFrame(() => valueField.current?.select());
    return () => cancelAnimationFrame(frame);
  }, [shown?.kind, tab]);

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
    if (tab === "gradient" && parsed && active) {
      commitGradient({
        ...parsed,
        stops: parsed.stops.map((s, i) => (i === stopIdx ? { ...s, color: token.ref } : s)),
      });
      return;
    }
    if (token.ref !== value) onCommit(token.ref);
    menu.close();
  };

  const stopPreview = parsed
    ? resolveGradientCss(formatGradient({ ...parsed, kind: "linear", angle: 90 }), tokens, mode)
    : undefined;

  return (
    <div
      role="dialog"
      aria-label={label}
      className="matter-menu screens-pop screens-color-pop"
      onKeyDown={onKeyDown}
    >
      {gradient && (
        <Segmented
          label="Paint type"
          value={tab}
          options={[
            { value: "solid", label: "Solid" },
            { value: "gradient", label: "Gradient" },
          ]}
          onChange={switchTab}
        />
      )}
      {tab === "gradient" && parsed ? (
        <div className="screens-grad">
          <div className="screens-grad-row">
            <Segmented
              label="Gradient shape"
              value={parsed.kind}
              options={[
                { value: "linear", label: "Linear" },
                { value: "radial", label: "Radial" },
              ]}
              onChange={(kind) => commitGradient({ ...parsed, kind: kind as GradientKind })}
            />
            {parsed.kind === "linear" ? (
              <div className="screens-grad-angle">
                <TextField
                  size="sm"
                  mono
                  className="screens-color-value screens-grad-deg"
                  aria-label="Gradient angle"
                  value={angleDraft.text}
                  onFocus={angleDraft.onFocus}
                  onBlur={angleDraft.onBlur}
                  onChange={(event) => angleDraft.setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      angleDraft.commit();
                    } else if (event.key === "Escape") angleDraft.revert();
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Rotate gradient 45 degrees"
                  icon={<Glyph name="rotate-cw" size={13} />}
                  onClick={() => commitGradient({ ...parsed, angle: (parsed.angle + 45) % 360 })}
                />
              </div>
            ) : (
              <MenuField
                size="sm"
                label="Radial origin"
                className="screens-insp-menu"
                value={
                  radialOrigins.some((o) => o.value === parsed.origin) ? parsed.origin : "center"
                }
                options={[...radialOrigins]}
                onChange={(origin) => commitGradient({ ...parsed, origin })}
              />
            )}
          </div>
          <div className="screens-grad-bar" style={{ background: stopPreview }}>
            <button
              type="button"
              className="screens-grad-track"
              aria-label="Add colour stop"
              title="Click bar to add a colour stop"
              onClick={(event) => {
                if (parsed.stops.length >= 6) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const at =
                  event.detail === 0
                    ? 50
                    : Math.max(
                        0,
                        Math.min(100, Math.round(((event.clientX - rect.left) / rect.width) * 100)),
                      );
                const color = active?.color ?? parsed.stops[0]?.color ?? starterPaint.ground;
                const nextStops = [...parsed.stops, { color, at }].sort((a, b) => a.at - b.at);
                const idx = nextStops.findIndex((s) => s.at === at && s.color === color);
                setActiveStop(Math.max(idx, 0));
                commitGradient({ ...parsed, stops: nextStops });
              }}
            />
            {parsed.stops.map((stop, index) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: CSS gradient stops are positional
                key={index}
                type="button"
                className="screens-grad-stop"
                data-active={index === stopIdx || undefined}
                style={{ left: `${stop.at}%` }}
                aria-label={`Stop ${index + 1} at ${stop.at}%`}
                onClick={(event) => {
                  event.stopPropagation();
                  setActiveStop(index);
                }}
              >
                <span
                  className="screens-grad-stop-fill"
                  style={{ background: resolveGradientCss(stop.color, tokens, mode) }}
                />
              </button>
            ))}
          </div>
          {active && (
            <div className="screens-color-edit">
              <Swatch
                shown={colorShown(active.color, tokens)}
                modes={tokens.modes}
                tokens={tokens}
                mode={mode}
              />
              <TextField
                ref={valueField}
                size="sm"
                mono
                className="screens-color-value"
                aria-label="Stop colour"
                placeholder="Hex, rgba or {color.x}"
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
                  } else if (event.key === "Escape") draft.revert();
                }}
              />
              <TextField
                size="sm"
                mono
                className="screens-color-value screens-grad-pct"
                aria-label="Stop position percent"
                value={pctDraft.text}
                onFocus={pctDraft.onFocus}
                onBlur={pctDraft.onBlur}
                onChange={(event) => pctDraft.setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    pctDraft.commit();
                  } else if (event.key === "Escape") pctDraft.revert();
                }}
              />
              {parsed.stops.length > 2 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Remove colour stop"
                  icon={<Glyph name="minus" size={13} />}
                  onClick={() => {
                    const nextStops = parsed.stops.filter((_, i) => i !== stopIdx);
                    setActiveStop(Math.max(0, stopIdx - 1));
                    commitGradient({ ...parsed, stops: nextStops });
                  }}
                />
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="screens-color-edit">
          <Swatch shown={shown ?? "mixed"} modes={tokens.modes} tokens={tokens} mode={mode} large />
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
      )}
      {tab === "solid" && current && (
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
