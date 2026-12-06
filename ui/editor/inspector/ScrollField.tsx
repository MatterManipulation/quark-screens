// How far a frame that clips is shown scrolled: px along its axis, or to its end. A state
// sets it for a long page's lower part, so it doesn't drift when the page above it changes.
import { scrollAxis, scrolls } from "../../../src/model/scroll.js";
import { NumberField } from "./NumberField.js";
import { GlyphButton } from "./parts.js";
import type { Target } from "./target.js";
import { isMixed } from "./values.js";

type Scroll = number | "end" | null;

/** A frame shows scrolled only where it scrolls or clips; a screen's root scrolls unless it
 * is set not to (then Scrolls turns it back on first). */
export function clipsContent(t: Target): boolean {
  const scroll = t.get("scroll");
  return t.isRoot ? scroll !== false : t.get("clip") === true || scrolls(scroll);
}

export function ScrollField({ t }: { t: Target }) {
  const only = t.nodes.length === 1 ? t.nodes[0] : undefined;
  if (only?.type !== "frame" || !clipsContent(t)) return null;
  const value = t.get("scroll");
  if (isMixed(value)) return null;
  const atEnd = value === "end";
  const across = scrollAxis(only, t.isRoot) === "x";
  // Back at the start, a frame that scrolled only for its offset keeps scrolling.
  const start = t.isRoot || t.get("clip") === true ? null : true;
  const commit = (next: Scroll) =>
    t.set({ scroll: next === null || next === 0 ? start : next }, "Change scroll");
  return (
    <NumberField<Scroll>
      label="Scroll"
      name={across ? "Scrolled across" : "Scrolled down"}
      value={value}
      target={t.key}
      placeholder="0"
      min={0}
      changed={t.changed.has("scroll")}
      format={(shown) => (shown === "end" ? "End" : typeof shown === "number" ? String(shown) : "")}
      parse={(text, one) => {
        if (text.trim().toLowerCase() === "end") return "end";
        const px = one(text);
        return px === null || typeof px === "number" ? px : undefined;
      }}
      after={
        <GlyphButton
          label={atEnd ? "Show from the start" : "Show at the end"}
          glyph={across ? "arrow-right-to-line" : "arrow-down-to-line"}
          pressed={atEnd}
          onPress={() => commit(atEnd ? null : "end")}
        />
      }
      onCommit={commit}
    />
  );
}
