// A layer's surface: fill, corners (one or per corner), stroke and effects.
import { MenuField, TextField } from "@matter/ui";
import { useState } from "react";
import { starterPaint } from "../../../src/model/paint.js";
import { tokenPath } from "../../../src/model/validate.js";
import { ColorField } from "./ColorField.js";
import { NumberField, type NumberValue } from "./NumberField.js";
import { AddButton, GlyphButton, RemoveButton, Row, Section } from "./parts.js";
import type { Target } from "./target.js";
import { useDraft } from "./useDraft.js";
import {
  expandCorners,
  type Four,
  isMixed,
  packCorners,
  replaceAt,
  tokenLabel,
  tokensOfType,
} from "./values.js";

function Paint({ t, name, label }: { t: Target; name: "fill" | "stroke"; label: string }) {
  return (
    <ColorField
      label={label}
      value={t.get(name)}
      tokens={t.doc.tokens}
      mode={t.mode}
      target={t.key}
      gradient={name === "fill"}
      onCommit={(value) => t.set({ [name]: value }, `Change ${label.toLowerCase()}`)}
    />
  );
}

/**
 * Removing from a plain layer clears the field; on an instance (or inside one) clearing
 * would bring the component's value back, so it sets an explicit "nothing" instead.
 */
const inherits = (t: Target) => t.instance !== undefined || t.inside !== undefined;

export function FillSection({ t }: { t: Target }) {
  if (!t.has("fill")) return null;
  const fill = t.get("fill");
  const add = { label: "Add fill", onSelect: () => t.set({ fill: starterPaint.fill }, "Add fill") };
  return (
    <Section
      title="Fill"
      action={fill === undefined && <AddButton label="Add fill" entries={[add]} />}
    >
      {fill !== undefined && (
        <Row label="Colour" changed={t.changed.has("fill")}>
          <Paint t={t} name="fill" label="Fill" />
          <RemoveButton
            label="Remove fill"
            onPress={() => t.set({ fill: inherits(t) ? "transparent" : null }, "Remove fill")}
          />
        </Row>
      )}
    </Section>
  );
}

const cornerNames = ["Top left", "Top right", "Bottom right", "Bottom left"] as const;
const cornerHandles = ["TL", "TR", "BR", "BL"] as const;

export function CornersSection({ t }: { t: Target }) {
  const value = t.get("radius");
  const corners = isMixed(value) ? undefined : expandCorners(value);
  const uneven = Array.isArray(value) && new Set(value).size > 1;
  const [perCorner, setPerCorner] = useState(uneven);
  if (!t.has("radius")) return null;
  const open = perCorner || uneven;
  const toggle = (
    <GlyphButton
      label={open ? "One radius for all corners" : "Radius per corner"}
      glyph="square-dashed"
      pressed={open}
      onPress={() => {
        if (open && corners) t.set({ radius: corners[0] }, "Change corners");
        setPerCorner(!open);
      }}
    />
  );
  const four: Four = corners ?? [0, 0, 0, 0];
  return (
    <Section title="Corners">
      {open ? (
        <Row label="Radius" changed={t.changed.has("radius")}>
          <div className="screens-insp-quad">
            {cornerNames.map((corner, index) => (
              <NumberField
                key={corner}
                label={`${corner} radius`}
                handle={cornerHandles[index] ?? ""}
                value={isMixed(value) ? value : four[index]}
                target={t.key}
                placeholder="0"
                min={0}
                clearable={false}
                tokens={t.dimTokens}
                onCommit={(next) => {
                  if (next !== null)
                    t.setEach(
                      (node) => ({
                        radius: packCorners(
                          replaceAt(expandCorners(node.radius) ?? [0, 0, 0, 0], index, next),
                        ),
                      }),
                      "Change corners",
                    );
                }}
              />
            ))}
          </div>
          {toggle}
        </Row>
      ) : (
        <NumberField
          label="Radius"
          value={isMixed(value) ? value : corners?.[0]}
          target={t.key}
          placeholder="0"
          min={0}
          tokens={t.dimTokens}
          changed={t.changed.has("radius")}
          after={toggle}
          onCommit={(radius: NumberValue) => t.set({ radius }, "Change corners")}
        />
      )}
    </Section>
  );
}

const sideOptions = [
  { value: "all", label: "All sides" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "x", label: "Left and right" },
  { value: "y", label: "Top and bottom" },
];
const styleOptions = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];

export function StrokeSection({ t }: { t: Target }) {
  if (!t.has("stroke")) return null;
  const stroke = t.get("stroke");
  const sides = t.get("strokeSides");
  const style = t.get("strokeStyle");
  const add = {
    label: "Add stroke",
    onSelect: () => t.set({ stroke: starterPaint.stroke }, "Add stroke"),
  };
  return (
    <Section
      title="Stroke"
      action={stroke === undefined && <AddButton label="Add stroke" entries={[add]} />}
    >
      {stroke !== undefined && (
        <>
          <Row label="Colour" changed={t.changed.has("stroke")}>
            <Paint t={t} name="stroke" label="Stroke" />
            <RemoveButton
              label="Remove stroke"
              onPress={() =>
                t.set(
                  inherits(t)
                    ? { strokeW: 0 }
                    : { stroke: null, strokeW: null, strokeSides: null, strokeStyle: null },
                  "Remove stroke",
                )
              }
            />
          </Row>
          <NumberField
            label="Width"
            name="Stroke width"
            value={t.get("strokeW")}
            target={t.key}
            placeholder="1"
            min={0}
            tokens={t.dimTokens}
            changed={t.changed.has("strokeW")}
            onCommit={(strokeW) => t.set({ strokeW }, "Change stroke width")}
          />
          <Row label="Sides" changed={t.changed.has("strokeSides") || t.changed.has("strokeStyle")}>
            <MenuField
              size="sm"
              label="Stroke sides"
              className="screens-insp-menu"
              value={isMixed(sides) ? "all" : String(sides ?? "all")}
              options={sideOptions}
              onChange={(next) =>
                t.set({ strokeSides: next === "all" ? null : next }, "Change stroke sides")
              }
            />
            <MenuField
              size="sm"
              label="Stroke style"
              className="screens-insp-menu"
              value={isMixed(style) ? "solid" : String(style ?? "solid")}
              options={styleOptions}
              onChange={(next) =>
                t.set({ strokeStyle: next === "solid" ? null : next }, "Change stroke style")
              }
            />
          </Row>
        </>
      )}
    </Section>
  );
}

const motionOptions = [
  { value: "spin", label: "Spin" },
  { value: "pulse", label: "Pulse" },
  { value: "float", label: "Float" },
  { value: "shimmer", label: "Shimmer" },
];

export function EffectsSection({ t }: { t: Target }) {
  const shadow = t.get("shadow");
  const blur = t.get("blur");
  const motion = t.get("motion");
  const hasMotion = motion !== undefined && motion !== "none";
  const entries = [
    ...(t.has("shadow") && shadow === undefined
      ? [{ label: "Add shadow", onSelect: () => t.set({ shadow: firstShadow(t) }, "Add shadow") }]
      : []),
    ...(t.has("blur") && blur === undefined
      ? [
          {
            label: "Add background blur",
            onSelect: () => t.set({ blur: 12 }, "Add background blur"),
          },
        ]
      : []),
    ...(t.has("motion") && !hasMotion
      ? [{ label: "Add motion", onSelect: () => t.set({ motion: "float" }, "Add motion") }]
      : []),
  ];
  return (
    <Section title="Effects" action={<AddButton label="Add an effect" entries={entries} />}>
      <NumberField
        label="Opacity"
        value={t.get("opacity")}
        target={t.key}
        placeholder="100"
        min={0}
        max={1}
        scale={100}
        changed={t.changed.has("opacity")}
        onCommit={(value) => t.set({ opacity: value === 1 ? null : value }, "Change opacity")}
      />
      {t.has("shadow") && shadow !== undefined && <Shadow t={t} value={shadow} />}
      {t.has("blur") && blur !== undefined && (
        <NumberField
          label="Blur"
          value={blur}
          target={t.key}
          min={0}
          tokens={t.dimTokens}
          changed={t.changed.has("blur")}
          after={
            <RemoveButton
              label="Remove background blur"
              onPress={() => t.set({ blur: inherits(t) ? 0 : null }, "Remove background blur")}
            />
          }
          onCommit={(next) => t.set({ blur: next }, "Change background blur")}
        />
      )}
      {t.has("motion") && hasMotion && (
        <Row label="Motion" changed={t.changed.has("motion")}>
          <MenuField
            size="sm"
            label="Motion"
            className="screens-insp-menu screens-insp-wide"
            value={isMixed(motion) ? "" : String(motion)}
            options={[
              ...(isMixed(motion) ? [{ value: "", label: "Mixed" }] : []),
              ...motionOptions,
            ]}
            onChange={(next) => next && t.set({ motion: next }, "Change motion")}
          />
          <RemoveButton
            label="Remove motion"
            onPress={() => t.set({ motion: inherits(t) ? "none" : null }, "Remove motion")}
          />
        </Row>
      )}
    </Section>
  );
}

/** A soft drop shadow in the starter grey, for a file without shadow tokens. */
const plainShadow = `0 2 8 0 ${starterPaint.missing}`;

function firstShadow(t: Target): string {
  const token = tokensOfType(t.doc.tokens, "shadow")[0];
  return token ? `{${token}}` : plainShadow;
}

function Shadow({ t, value }: { t: Target; value: unknown }) {
  const names = tokensOfType(t.doc.tokens, "shadow");
  const path = tokenPath(value);
  const raw = !isMixed(value) && !path && typeof value === "string";
  const draft = useDraft(raw ? value : "", t.key, (text) => {
    if (text.trim()) t.set({ shadow: text.trim() }, "Change shadow");
  });
  return (
    <>
      <Row label="Shadow" changed={t.changed.has("shadow")}>
        <MenuField
          size="sm"
          label="Shadow"
          className="screens-insp-menu screens-insp-wide"
          value={isMixed(value) ? "" : path ? path : "custom"}
          options={[
            ...(isMixed(value) ? [{ value: "", label: "Mixed" }] : []),
            ...names.map((name) => ({ value: name, label: tokenLabel(name) })),
            { value: "custom", label: "Custom" },
          ]}
          onChange={(next) => {
            if (next === "") return;
            if (next === "custom") {
              if (!raw) t.set({ shadow: plainShadow }, "Change shadow");
            } else t.set({ shadow: `{${next}}` }, "Change shadow");
          }}
        />
        <RemoveButton
          label="Remove shadow"
          onPress={() => t.set({ shadow: inherits(t) ? "none" : null }, "Remove shadow")}
        />
      </Row>
      {raw && (
        <Row label="">
          <TextField
            size="sm"
            mono
            className="screens-insp-text"
            aria-label="Shadow value"
            spellCheck={false}
            value={draft.text}
            onFocus={draft.onFocus}
            onBlur={draft.onBlur}
            onChange={(event) => draft.setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") draft.commit();
              if (event.key === "Escape") {
                event.stopPropagation();
                draft.revert();
              }
            }}
          />
        </Row>
      )}
    </>
  );
}
