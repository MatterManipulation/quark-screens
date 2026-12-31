// Width and height as Fixed, Hug or Fill; min, max, grow and self-alignment on demand.
// The screen's own root takes the screen's size and device instead.
import { MenuField } from "@matter/ui";
import { type FieldName, fields } from "../../../src/model/fields.js";
import { drawnSize } from "./measure.js";
import { NumberField } from "./NumberField.js";
import { AddButton, RemoveButton, Row, Section } from "./parts.js";
import { ScreenSize } from "./ScreenPanel.js";
import type { Target } from "./target.js";
import { changeLabel, isMixed, sizeMode } from "./values.js";

const modeOptions = [
  { value: "auto", label: "Auto" },
  { value: "fixed", label: "Fixed" },
  { value: "hug", label: "Hug" },
  { value: "fill", label: "Fill" },
];
const extras = [
  "minW",
  "maxW",
  "minH",
  "maxH",
  "grow",
  "self",
] as const satisfies readonly FieldName[];
const selfOptions = [
  { value: "auto", label: "As the frame says" },
  { value: "start", label: "Start" },
  { value: "center", label: "Centre" },
  { value: "end", label: "End" },
  { value: "stretch", label: "Stretch" },
];

export function SizeSection({
  t,
  apply,
}: {
  t: Target;
  apply: Parameters<typeof ScreenSize>[0]["apply"];
}) {
  if (t.isRoot)
    return (
      <Section title="Size">
        <ScreenSize doc={t.doc} screen={t.screen} apply={apply} />
      </Section>
    );
  const missing = extras.filter((name) => t.has(name) && t.get(name) === undefined);
  const shown = extras.filter((name) => t.has(name) && t.get(name) !== undefined);
  return (
    <Section
      title="Size"
      action={
        <AddButton
          label="Add a size limit"
          entries={missing.map((name) => ({
            label: fields[name].label,
            onSelect: () =>
              t.set(
                { [name]: name === "self" ? "center" : name === "grow" ? 1 : startOf(t, name) },
                changeLabel(name),
              ),
          }))}
        />
      }
    >
      {sized(t) ? (
        <NumberField
          label="Size"
          value={t.get("size")}
          target={t.key}
          placeholder={t.types.includes("dots") ? "4" : "20"}
          min={1}
          tokens={t.dimTokens}
          changed={t.changed.has("size")}
          onCommit={(size) => t.set({ size }, "Change size")}
        />
      ) : (
        <>
          <Axis t={t} name="w" />
          <Axis t={t} name="h" />
        </>
      )}
      {shown.map((name) =>
        name === "self" ? (
          <Row key={name} label="Align self" changed={t.changed.has(name)}>
            <MenuField
              size="sm"
              label="Align self"
              className="screens-insp-menu"
              value={isMixed(t.get(name)) ? "auto" : String(t.get(name))}
              options={selfOptions}
              onChange={(self) => t.set({ self }, changeLabel(name))}
            />
            <RemoveButton
              label="Remove align self"
              onPress={() => t.set({ self: null }, changeLabel(name))}
            />
          </Row>
        ) : (
          <NumberField
            key={name}
            label={fields[name].label}
            value={t.get(name)}
            target={t.key}
            min={0}
            max={name === "grow" ? 100 : undefined}
            tokens={name === "grow" ? [] : t.dimTokens}
            changed={t.changed.has(name)}
            after={
              <RemoveButton
                label={`Remove ${fields[name].label.toLowerCase()}`}
                onPress={() => t.set({ [name]: null }, changeLabel(name))}
              />
            }
            onCommit={(value) => t.set({ [name]: value }, changeLabel(name))}
          />
        ),
      )}
    </Section>
  );
}

/** Icons and working dots take one size for both sides. */
function sized(t: Target): boolean {
  return t.types.every((type) => type === "icon" || type === "dots");
}

function startOf(t: Target, name: FieldName): number {
  const only = t.nodes[0];
  const drawn = only ? drawnSize(t.screen.id, only.id) : undefined;
  if (!drawn) return 0;
  return name === "minW" || name === "maxW" ? drawn.w : drawn.h;
}

function Axis({ t, name }: { t: Target; name: "w" | "h" }) {
  const value = t.get(name);
  const mode = isMixed(value) ? undefined : (sizeMode(value) ?? "auto");
  const label = name === "w" ? "Width" : "Height";
  // Not fixed: the field shows what the layer measures now, the menu why.
  const drawn =
    t.nodes.length === 1 && t.nodes[0] ? drawnSize(t.screen.id, t.nodes[0].id) : undefined;
  const placeholder = isMixed(value) ? "Mixed" : drawn ? String(drawn[name]) : "–";
  const toMode = (next: string) => {
    if (next === mode) return;
    if (next === "auto") return t.set({ [name]: null }, `Change ${label.toLowerCase()}`);
    if (next === "hug" || next === "fill")
      return t.set({ [name]: next }, `Change ${label.toLowerCase()}`);
    t.set({ [name]: drawn ? drawn[name] : 100 }, `Change ${label.toLowerCase()}`);
  };
  return (
    <NumberField
      label={label}
      value={mode === "fixed" ? value : isMixed(value) ? value : undefined}
      target={t.key}
      placeholder={placeholder}
      min={0}
      tokens={t.dimTokens}
      changed={t.changed.has(name)}
      after={
        <MenuField
          size="sm"
          label={`${label} sizing`}
          className="screens-insp-menu screens-insp-mode"
          value={mode ?? "auto"}
          options={modeOptions}
          onChange={toMode}
        />
      }
      onCommit={(next) => t.set({ [name]: next }, `Change ${label.toLowerCase()}`)}
    />
  );
}
