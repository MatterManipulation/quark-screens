// Type: a type style token, or its parts (font, size, weight, line height, letter
// spacing); colour, alignment, line limit and the style toggles.
import { MenuField } from "@matter/ui";
import { tokenValue } from "../../../src/model/tokens.js";
import type { Typography } from "../../../src/model/types.js";
import { tokenPath } from "../../../src/model/validate.js";
import { customFontFamily, fontFamilies } from "../../art/fonts.js";
import { ColorField } from "./ColorField.js";
import { NumberField } from "./NumberField.js";
import { GlyphButton, GlyphChoice, Row, Section } from "./parts.js";
import { runAware } from "./runs.js";
import type { Target } from "./target.js";
import {
  describeTypography,
  isMixed,
  tokenLabel,
  tokensOfType,
  typeTokens,
  weightName,
  weights,
} from "./values.js";

/** The type style the layer follows, resolved, for the placeholders of its parts. */
function styleOf(t: Target): Typography | undefined {
  const path = tokenPath(t.get("font"));
  if (!path) return undefined;
  return typeTokens(t.doc.tokens, t.mode).find((token) => token.name === path)?.value;
}

function placeholderOf(value: unknown): string {
  return typeof value === "number" ? String(value) : "";
}

export function TypeSection({ t: own }: { t: Target }) {
  // With styled words, a field the runs differ in reads Mixed, and setting it sets every word.
  const t = runAware(own);
  if (!t.has("family")) return null;
  const style = styleOf(t);
  const font = t.get("font");
  const family = t.get("family");
  const weight = t.get("weight");
  const styles = typeTokens(t.doc.tokens, t.mode);
  const familyTokens = tokensOfType(t.doc.tokens, "fontFamily");
  const customFonts = [
    ...new Set(
      Object.values(t.doc.assets ?? {})
        .filter((asset) => asset.type === "font/woff2")
        .map((asset) => customFontFamily(asset)),
    ),
  ];
  const familyPath = tokenPath(family);
  const familyValue = isMixed(family)
    ? "mixed"
    : familyPath
      ? `{${familyPath}}`
      : String(family ?? "");
  const shownFamily = style?.family ?? "Inter";

  return (
    <Section title="Type">
      {styles.length > 0 && (
        <Row label="Type style" changed={t.changed.has("font")}>
          <MenuField
            size="sm"
            label="Type style"
            className="screens-insp-menu screens-insp-wide"
            value={isMixed(font) ? "mixed" : (tokenPath(font) ?? "")}
            options={[
              ...(isMixed(font) ? [{ value: "mixed", label: "Mixed" }] : []),
              { value: "", label: "None" },
              ...styles.map((token) => ({
                value: token.name,
                label: tokenLabel(token.name),
                description: describeTypography(token.value),
                ...(token.value?.family && { face: `"${token.value.family}"` }),
              })),
            ]}
            onChange={(next) =>
              next !== "mixed" && t.set({ font: next ? `{${next}}` : null }, "Change type style")
            }
          />
        </Row>
      )}
      <Row label="Font" changed={t.changed.has("family")}>
        <MenuField
          size="sm"
          label="Font"
          className="screens-insp-menu screens-insp-wide"
          value={familyValue}
          options={[
            ...(isMixed(family) ? [{ value: "mixed", label: "Mixed" }] : []),
            {
              value: "",
              label: style ? `${shownFamily}, from the style` : `${shownFamily}, the default`,
              face: `"${shownFamily}"`,
            },
            ...familyTokens.map((name) => ({
              value: `{${name}}`,
              label: tokenLabel(name),
              description: String(tokenValue(t.doc.tokens, name, t.mode) ?? ""),
              group: "Tokens",
              face: `"${String(tokenValue(t.doc.tokens, name, t.mode) ?? "")}"`,
            })),
            ...customFonts.map((name) => ({
              value: name,
              label: name,
              face: `"${name}"`,
              group: "Project fonts",
            })),
            ...fontFamilies.map((name) => ({
              value: name,
              label: name,
              face: `"${name}"`,
              group: "Fonts",
            })),
          ]}
          onChange={(next) => next !== "mixed" && t.set({ family: next || null }, "Change font")}
        />
      </Row>
      <Row label="Size" changed={t.changed.has("size") || t.changed.has("weight")}>
        <div className="screens-insp-pair">
          <NumberField
            label="Font size"
            handle="glyph:a-large-small"
            value={t.get("size")}
            target={t.key}
            placeholder={placeholderOf(style?.size) || "16"}
            min={1}
            max={999}
            tokens={t.dimTokens}
            onCommit={(size) => t.set({ size }, "Change font size")}
          />
          <MenuField
            size="sm"
            label="Weight"
            className="screens-insp-menu"
            value={isMixed(weight) ? "mixed" : weight === undefined ? "" : String(weight)}
            options={[
              ...(isMixed(weight) ? [{ value: "mixed", label: "Mixed" }] : []),
              {
                value: "",
                label: typeof style?.weight === "number" ? weightName(style.weight) : "Regular",
                description: typeof style?.weight === "number" ? "From the style" : "The default",
              },
              ...weights.map((value) => ({ value: String(value), label: weightName(value) })),
            ]}
            onChange={(next) =>
              next !== "mixed" && t.set({ weight: next ? Number(next) : null }, "Change weight")
            }
          />
        </div>
      </Row>
      <Row label="Spacing" changed={t.changed.has("leading") || t.changed.has("tracking")}>
        <div className="screens-insp-pair">
          <NumberField
            label="Line height"
            handle="glyph:arrow-up-down"
            value={t.get("leading")}
            target={t.key}
            placeholder={placeholderOf(style?.leading) || "1.4"}
            min={0}
            step={0.1}
            tokens={t.dimTokens}
            onCommit={(leading) => t.set({ leading }, "Change line height")}
          />
          <NumberField
            label="Letter spacing"
            handle="glyph:arrow-left-right"
            value={t.get("tracking")}
            target={t.key}
            placeholder={placeholderOf(style?.tracking) || "0"}
            step={0.01}
            tokens={t.dimTokens}
            onCommit={(tracking) => t.set({ tracking }, "Change letter spacing")}
          />
        </div>
      </Row>
      <Row label="Colour" changed={t.changed.has("color")}>
        <ColorField
          label="Text colour"
          value={t.get("color")}
          tokens={t.doc.tokens}
          mode={t.mode}
          target={t.key}
          onCommit={(color) => t.set({ color }, "Change text colour")}
        />
      </Row>
      <Row label="Align" changed={t.changed.has("textAlign")}>
        <GlyphChoice
          label="Text align"
          value={alignOf(t.get("textAlign"))}
          options={[
            { value: "start", label: "Align left", glyph: "text-align-start" },
            { value: "center", label: "Align centre", glyph: "text-align-center" },
            { value: "end", label: "Align right", glyph: "text-align-end" },
          ]}
          onChange={(next) =>
            t.set({ textAlign: next === "start" ? null : next }, "Change text align")
          }
        />
      </Row>
      <Toggles t={t} />
      {t.has("lines") && (
        <NumberField
          label="Max lines"
          value={t.get("lines")}
          target={t.key}
          placeholder="No limit"
          min={1}
          max={99}
          changed={t.changed.has("lines")}
          onCommit={(lines) => t.set({ lines }, "Change max lines")}
        />
      )}
    </Section>
  );
}

function alignOf(value: unknown): "start" | "center" | "end" | undefined {
  if (isMixed(value)) return undefined;
  return value === "center" || value === "end" ? value : "start";
}

function Toggles({ t }: { t: Target }) {
  const flag = (name: "italic" | "nowrap") => t.get(name) === true;
  const decoration = t.get("decoration");
  const transform = t.get("transform");
  const digits = t.get("digits");
  return (
    <Row label="Emphasis">
      <div className="screens-insp-toggles">
        <GlyphButton
          label="Italic"
          glyph="italic"
          pressed={flag("italic")}
          onPress={() => t.set({ italic: flag("italic") ? null : true }, "Change italic")}
        />
        {t.has("decoration") && (
          <>
            <GlyphButton
              label="Underline"
              glyph="underline"
              pressed={decoration === "underline"}
              onPress={() =>
                t.set(
                  { decoration: decoration === "underline" ? null : "underline" },
                  "Change decoration",
                )
              }
            />
            <GlyphButton
              label="Strikethrough"
              glyph="strikethrough"
              pressed={decoration === "strike"}
              onPress={() =>
                t.set(
                  { decoration: decoration === "strike" ? null : "strike" },
                  "Change decoration",
                )
              }
            />
          </>
        )}
        {t.has("transform") && (
          <>
            <GlyphButton
              label="Upper case"
              glyph="case-upper"
              pressed={transform === "upper"}
              onPress={() =>
                t.set({ transform: transform === "upper" ? null : "upper" }, "Change case")
              }
            />
            <GlyphButton
              label="Lower case"
              glyph="case-lower"
              pressed={transform === "lower"}
              onPress={() =>
                t.set({ transform: transform === "lower" ? null : "lower" }, "Change case")
              }
            />
          </>
        )}
        <GlyphButton
          label="Even-width digits"
          glyph="hash"
          pressed={digits === "tabular"}
          onPress={() =>
            t.set({ digits: digits === "tabular" ? null : "tabular" }, "Change digits")
          }
        />
        {t.has("nowrap") && (
          <GlyphButton
            label="Single line"
            glyph="whole-word"
            pressed={flag("nowrap")}
            onPress={() => t.set({ nowrap: flag("nowrap") ? null : true }, "Change single line")}
          />
        )}
      </div>
    </Row>
  );
}
