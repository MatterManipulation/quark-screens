// A part's checkbox in Compare. "mixed" marks a part that comes along with a chosen one.
// The kit has no checkbox: a native one, unseen, over a box drawn in Matter's colours.
import { Glyph } from "../glyph.js";

export function Check({
  checked,
  label,
  onChange,
}: {
  readonly checked: boolean | "mixed";
  readonly label: string;
  readonly onChange: (next: boolean) => void;
}) {
  return (
    <span className="screens-check" data-checked={checked}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked === true}
        ref={(el) => {
          if (el) el.indeterminate = checked === "mixed";
        }}
        onChange={(event) => onChange(event.target.checked || checked === "mixed")}
      />
      {checked === true && <Glyph name="check" size={12} />}
      {checked === "mixed" && <Glyph name="minus" size={12} />}
    </span>
  );
}
