// A type style's value in one mode (or every mode), and a font token's: the style reads
// as its size, leading and weight; pressing it opens its family, size, weight, line
// height and letter spacing.
import { MenuField, type MenuOption, usePopoverMenu } from "@matter/ui";
import type { KeyboardEvent } from "react";
import { tokenPath, tokenValue } from "../../../src/model/tokens.js";
import type { Tokens, TokenValue, Typography } from "../../../src/model/types.js";
import { fontFamilies } from "../../art/fonts.js";
import { NumberField, type NumberValue } from "../inspector/NumberField.js";
import { Row } from "../inspector/parts.js";
import { tokensOfType, weightName, weights } from "../inspector/values.js";
import { AliasChip } from "./parts.js";

/** "26/1.2 · Semibold", each part read through the tokens it names. */
export function typeWords(tokens: Tokens, type: Typography, mode: string): string {
  const read = (value: unknown) => {
    const path = tokenPath(value);
    return path ? tokenValue(tokens, path, mode) : value;
  };
  const size = read(type.size);
  const leading = read(type.leading);
  const weight = read(type.weight);
  const head = `${typeof size === "number" ? size : "–"}${typeof leading === "number" ? `/${leading}` : ""}`;
  return typeof weight === "number" ? `${head} · ${weightName(weight)}` : head;
}

/** The fonts a family field offers: the file's font tokens, then Screens' bundled fonts. */
export function familyOptions(tokens: Tokens, mode: string, current: string): MenuOption<string>[] {
  const named = tokensOfType(tokens, "fontFamily").map((name) => {
    const family = String(tokenValue(tokens, name, mode) ?? "");
    return {
      value: `{${name}}`,
      label: name,
      description: family,
      face: `"${family}"`,
      group: "Tokens",
    };
  });
  const plain = fontFamilies.includes(current) || tokenPath(current) || !current ? [] : [current];
  return [
    ...named,
    ...[...plain, ...fontFamilies].map((family) => ({
      value: family,
      label: family,
      face: `"${family}"`,
      group: "Fonts",
    })),
  ];
}

type Props = {
  readonly name: string;
  readonly mode: string | undefined;
  readonly own: TokenValue | undefined;
  readonly tokens: Tokens;
  readonly onCommit: (value: TokenValue) => void;
};

export function FontCell({ name, mode, own, tokens, onCommit }: Props) {
  const shownMode = mode ?? tokens.modes[0] ?? "";
  const value = typeof own === "string" ? own : "";
  return (
    <span className="screens-tok-cell">
      <MenuField
        size="xs"
        label={`${name}${mode ? ` in ${mode}` : ""}`}
        className="screens-tok-menu"
        value={value}
        options={familyOptions(tokens, shownMode, value).filter(
          (option) => option.value !== `{${name}}`,
        )}
        onChange={(next) => next !== value && onCommit(next)}
      />
    </span>
  );
}

export function TypeCell({ name, mode, own, tokens, onCommit }: Props) {
  const menu = usePopoverMenu();
  const shownMode = mode ?? tokens.modes[0] ?? "";
  const alias = tokenPath(own);
  const resolved = tokenValue(tokens, name, shownMode);
  const style = typeof resolved === "object" ? resolved : undefined;
  const where = mode ? ` in ${mode}` : "";
  return (
    <span ref={menu.wrap} className="matter-menu-field screens-tok-cell">
      <button
        ref={menu.trigger}
        type="button"
        className="screens-tok-value"
        aria-label={`${name}${where}: ${alias ? `points at ${alias}` : style ? typeWords(tokens, style, shownMode) : "no value"}`}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        onClick={() => menu.setOpen(!menu.open)}
      >
        {alias ? (
          <AliasChip>{alias}</AliasChip>
        ) : (
          <span className="screens-tok-words" data-mono="">
            {style ? typeWords(tokens, style, shownMode) : "–"}
          </span>
        )}
      </button>
      {menu.open && style && (
        <TypePopover
          title={`${name}${where}`}
          style={typeof own === "object" ? own : style}
          tokens={tokens}
          mode={shownMode}
          menu={menu}
          onCommit={onCommit}
        />
      )}
    </span>
  );
}

function TypePopover({
  title,
  style,
  tokens,
  mode,
  menu,
  onCommit,
}: {
  title: string;
  style: Typography;
  tokens: Tokens;
  mode: string;
  menu: ReturnType<typeof usePopoverMenu>;
  onCommit: (value: TokenValue) => void;
}) {
  const dims = tokensOfType(tokens, "dimension");
  const change = (part: keyof Typography, value: NumberValue | string) => {
    const { [part]: _old, ...rest } = style;
    onCommit(value === null || value === "" ? rest : { ...rest, [part]: value });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab" || (event.target as HTMLElement).closest("input, button")) return;
    menu.onKeyDown(event);
  };
  const family = typeof style.family === "string" ? style.family : "";
  const weight = style.weight;
  return (
    <div
      role="dialog"
      aria-label={title}
      className="matter-menu screens-pop screens-tok-pop screens-inspector"
      onKeyDown={onKeyDown}
    >
      <p className="screens-tok-pop-title">{title}</p>
      <Row label="Font">
        <MenuField
          size="sm"
          label="Font"
          className="screens-insp-menu screens-insp-wide"
          value={family}
          options={familyOptions(tokens, mode, family)}
          onChange={(next) => next !== family && change("family", next)}
        />
      </Row>
      <Row label="Size">
        <div className="screens-insp-pair">
          <NumberField
            label="Font size"
            handle="glyph:a-large-small"
            value={style.size}
            target={title}
            min={1}
            max={999}
            tokens={dims}
            clearable={false}
            onCommit={(size) => change("size", size)}
          />
          <MenuField
            size="sm"
            label="Weight"
            className="screens-insp-menu"
            value={weight === undefined ? "" : String(weight)}
            options={[
              ...(typeof weight === "string" ? [{ value: weight, label: weight }] : []),
              ...weights.map((item) => ({ value: String(item), label: weightName(item) })),
            ]}
            onChange={(next) =>
              change("weight", tokenPath(next) ? (next as NumberValue) : Number(next))
            }
          />
        </div>
      </Row>
      <Row label="Spacing">
        <div className="screens-insp-pair">
          <NumberField
            label="Line height"
            handle="glyph:arrow-up-down"
            value={style.leading}
            target={title}
            min={0}
            step={0.1}
            tokens={dims}
            onCommit={(leading) => change("leading", leading)}
          />
          <NumberField
            label="Letter spacing"
            handle="glyph:arrow-left-right"
            value={style.tracking}
            target={title}
            placeholder="0"
            step={0.01}
            tokens={dims}
            onCommit={(tracking) => change("tracking", tracking)}
          />
        </div>
      </Row>
    </div>
  );
}
