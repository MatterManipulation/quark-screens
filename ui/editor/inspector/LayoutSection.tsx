// How a frame lays out its children: direction and wrap, gap, padding (one to four values
// in one field, or per side), where they sit (the pad), clipping, scrolling and how far it shows
// scrolled; an overlay's place.
import { MenuField, Switch } from "@matter/ui";
import { useState } from "react";
import { scrolls } from "../../../src/model/scroll.js";
import type { Dim } from "../../../src/model/types.js";
import { AlignPad } from "./AlignPad.js";
import { ColorField } from "./ColorField.js";
import { NumberField } from "./NumberField.js";
import { GlyphButton, GlyphChoice, RemoveButton, Row, Section } from "./parts.js";
import { ScrollField } from "./ScrollField.js";
import type { Target } from "./target.js";
import {
  expandSides,
  type Four,
  formatSides,
  isMixed,
  packSides,
  parseSides,
  replaceAt,
} from "./values.js";

const sideNames = ["Top", "Right", "Bottom", "Left"] as const;
const overlayPlaces = [
  { value: "center", label: "Centre" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "full", label: "Whole screen" },
];

export function LayoutSection({ t }: { t: Target }) {
  if (!t.has("dir")) return null;
  const dirValue = t.get("dir");
  const dir = dirValue === "row" ? "row" : "column";
  const mixedDir = isMixed(dirValue);
  const align = t.get("align");
  const justify = t.get("justify");
  const wrap = t.get("wrap") === true;
  return (
    <Section title="Layout">
      <Row label="Direction" changed={t.changed.has("dir")}>
        <GlyphChoice
          label="Direction"
          value={mixedDir ? undefined : dir}
          options={[
            { value: "column", label: "Stack down", glyph: "arrow-down" },
            { value: "row", label: "Stack across", glyph: "arrow-right" },
          ]}
          onChange={(next) => t.set({ dir: next === "column" ? null : next }, "Change direction")}
        />
        <span className="screens-insp-push" />
        <GlyphButton
          label={wrap ? "Don't wrap" : "Wrap"}
          glyph="text-wrap"
          pressed={wrap}
          onPress={() => t.set({ wrap: wrap ? null : true }, "Change wrap")}
        />
      </Row>
      {t.has("cols") && (
        <NumberField
          label="Columns"
          value={t.get("cols")}
          target={t.key}
          placeholder="Flex"
          min={1}
          max={12}
          changed={t.changed.has("cols")}
          onCommit={(cols) => t.set({ cols }, "Change columns")}
        />
      )}
      <NumberField
        label="Gap"
        value={t.get("gap")}
        target={t.key}
        placeholder="0"
        min={0}
        tokens={t.dimTokens}
        changed={t.changed.has("gap")}
        onCommit={(gap) => t.set({ gap }, "Change gap")}
      />
      <Padding t={t} />
      {!isMixed(align) && !isMixed(justify) && !mixedDir && (
        <Row label="Align" changed={t.changed.has("align") || t.changed.has("justify")}>
          <AlignPad
            dir={dir}
            align={align as string | undefined}
            justify={justify as string | undefined}
            onChange={(fields, label) => t.set(fields, label)}
          />
        </Row>
      )}
      {/* An instance lays its component out again; clipping and scrolling stay the component's. */}
      {t.has("clip") && (
        <Row label="Clip content" changed={t.changed.has("clip")}>
          <Switch
            label="Clip content"
            checked={t.get("clip") === true}
            onChange={(on) => t.set({ clip: on ? true : null }, "Change clipping")}
          />
        </Row>
      )}
      {t.has("scroll") && (
        <Row label="Scrolls" changed={t.changed.has("scroll")}>
          <Switch
            label="Scrolls"
            checked={scrolls(t.get("scroll"))}
            onChange={(on) => t.set({ scroll: on ? true : null }, "Change scrolling")}
          />
        </Row>
      )}
      <ScrollField t={t} />
      {t.has("overlay") && <Overlay t={t} />}
    </Section>
  );
}

function Padding({ t }: { t: Target }) {
  const value = t.get("pad");
  const sides = isMixed(value) ? undefined : expandSides(value);
  const [open, setOpen] = useState(false);
  const toggle = (
    <GlyphButton
      label={open ? "One padding for all sides" : "Padding per side"}
      glyph="square-dashed"
      pressed={open}
      onPress={() => setOpen(!open)}
    />
  );
  // One field takes one to four values, as CSS and the agent's `pad` do, and shows them so.
  if (!open)
    return (
      <NumberField<Dim | readonly Dim[] | null>
        label="Padding"
        value={value}
        target={t.key}
        placeholder="0"
        min={0}
        tokens={t.dimTokens}
        changed={t.changed.has("pad")}
        after={toggle}
        format={formatSides}
        parse={(text, one) => parseSides(text, one)}
        onCommit={(pad) => t.set({ pad }, "Change padding")}
      />
    );
  const four: Four = sides ?? [0, 0, 0, 0];
  return (
    <Row label="Padding" changed={t.changed.has("pad")}>
      <div className="screens-insp-quad">
        {sideNames.map((side, index) => (
          <NumberField
            key={side}
            label={`${side} padding`}
            handle={side[0] ?? ""}
            value={isMixed(value) ? value : four[index]}
            target={t.key}
            placeholder="0"
            min={0}
            tokens={t.dimTokens}
            clearable={false}
            onCommit={(next) => {
              if (next !== null)
                // Each layer keeps its own other sides.
                t.setEach(
                  (node) => ({
                    pad: packSides(replaceAt(expandSides(node.pad) ?? [0, 0, 0, 0], index, next)),
                  }),
                  "Change padding",
                );
            }}
          />
        ))}
      </div>
      {toggle}
    </Row>
  );
}

function Overlay({ t }: { t: Target }) {
  const place = t.get("overlay");
  if (place === undefined || isMixed(place)) return null;
  return (
    <>
      <Row label="Overlay" changed={t.changed.has("overlay")}>
        <MenuField
          size="sm"
          label="Overlay place"
          className="screens-insp-menu"
          value={String(place)}
          options={overlayPlaces}
          onChange={(overlay) => t.set({ overlay }, "Change overlay")}
        />
        <RemoveButton
          label="Stop being an overlay"
          onPress={() => t.set({ overlay: null, scrim: null }, "Change overlay")}
        />
      </Row>
      <Row label="Scrim" changed={t.changed.has("scrim")}>
        <ColorField
          label="Scrim"
          value={t.get("scrim")}
          tokens={t.doc.tokens}
          mode={t.mode}
          target={t.key}
          onCommit={(scrim) => t.set({ scrim }, "Change scrim")}
        />
        {t.get("scrim") !== undefined && (
          <RemoveButton
            label="Remove scrim"
            onPress={() => t.set({ scrim: null }, "Change scrim")}
          />
        )}
      </Row>
    </>
  );
}
