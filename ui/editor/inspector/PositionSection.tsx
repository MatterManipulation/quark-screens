// Where a layer sits: in its frame's layout, free (pinned by its edges), or stuck to
// the top or bottom as it scrolls. Pins show only for a free layer. Any layer may turn.
import { MenuField } from "@matter/ui";
import { drawnPlace } from "./measure.js";
import { NumberField } from "./NumberField.js";
import { Row, Section } from "./parts.js";
import type { Target } from "./target.js";
import { isMixed, type Placement, pins, placementFields, placementOf } from "./values.js";

const options: { value: Placement; label: string; description: string }[] = [
  { value: "flow", label: "In the layout", description: "Its frame places it" },
  { value: "free", label: "Free", description: "Pinned by its edges" },
  { value: "top", label: "Stuck to the top", description: "Stays as the screen scrolls" },
  { value: "bottom", label: "Stuck to the bottom", description: "Stays as the screen scrolls" },
];
const pinWords = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" } as const;

export function PositionSection({ t }: { t: Target }) {
  if (t.isRoot || !t.has("top")) return null;
  const places = new Set(t.nodes.map(placementOf));
  const place = places.size === 1 ? [...places][0] : undefined;
  return (
    <Section title="Position">
      <Row
        label="Place"
        changed={pins.some((pin) => t.changed.has(pin)) || t.changed.has("sticky")}
      >
        <MenuField
          size="sm"
          label="Place"
          className="screens-insp-menu screens-insp-wide"
          value={place ?? "mixed"}
          options={place ? options : [{ value: "mixed", label: "Mixed" }, ...options]}
          onChange={(next) => {
            if (next === "mixed") return;
            // Free pins each layer where it is drawn now.
            t.setEach(
              (node) =>
                placementFields(
                  next,
                  node,
                  next === "free" ? drawnPlace(t.screen.id, node.id) : undefined,
                ),
              "Change position",
            );
          }}
        />
      </Row>
      {place === "free" && (
        <Row label="Pins">
          <div className="screens-insp-quad">
            {pins.map((pin) => (
              <NumberField
                key={pin}
                label={`${pinWords[pin]} edge`}
                handle={pinWords[pin][0] ?? ""}
                value={t.get(pin)}
                target={t.key}
                placeholder="–"
                tokens={t.dimTokens}
                onCommit={(value) => {
                  const others = pins.filter((other) => other !== pin && !isUnset(t.get(other)));
                  // The last pin stays: a free layer is pinned by at least one edge.
                  if (value === null && others.length === 0) return;
                  t.set({ [pin]: value }, "Change position");
                }}
              />
            ))}
          </div>
        </Row>
      )}
      {t.has("rotate") && (
        <NumberField
          label="Rotation"
          value={t.get("rotate")}
          target={t.key}
          placeholder="0"
          min={-360}
          max={360}
          changed={t.changed.has("rotate")}
          onCommit={(value) => t.set({ rotate: value === 0 ? null : value }, "Change rotation")}
        />
      )}
    </Section>
  );
}

function isUnset(value: unknown): boolean {
  return value === undefined || isMixed(value);
}
