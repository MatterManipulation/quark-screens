// Where a frame puts its children via a 3×3 alignment pad: one press sets both axes.
// Space between and Stretch sit beside it, since they spread along a whole axis.
import { type KeyboardEvent, useId } from "react";
import { GlyphButton } from "./parts.js";

const spots = ["start", "center", "end"] as const;
const rowWords = ["Top", "Centre", "Bottom"] as const;
const colWords = ["left", "centre", "right"] as const;
/** A cell by where it is: "Top left", "Centre", "Bottom right". */
function cellWords(row: number, col: number): string {
  if (row === 1 && col === 1) return "Centre";
  if (row === 1) return col === 0 ? "Centre left" : "Centre right";
  return `${rowWords[row]} ${colWords[col]}`;
}

type Fields = { readonly align?: string | null; readonly justify?: string | null };

export function AlignPad({
  dir,
  align,
  justify,
  onChange,
}: {
  dir: "row" | "column";
  align: string | undefined;
  justify: string | undefined;
  onChange: (fields: Fields, label: string) => void;
}) {
  const id = useId();
  const spread = justify === "between" || justify === "around";
  const stretched = align === undefined || align === "stretch";
  const main = spots.indexOf((justify ?? "start") as (typeof spots)[number]);
  const cross = spots.indexOf((align === "baseline" ? "start" : (align ?? "")) as never);
  /** A cell's place on each axis: rows run down, columns across. */
  const axes = (row: number, col: number) =>
    dir === "column" ? { main: row, cross: col } : { main: col, cross: row };
  const lit = (row: number, col: number) => {
    const at = axes(row, col);
    return (spread || at.main === main) && (stretched || at.cross === cross);
  };
  const focusAt = (() => {
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) if (lit(row, col)) return row * 3 + col;
    return 0;
  })();

  const choose = (row: number, col: number) => {
    const at = axes(row, col);
    const next: Fields = {
      align: spots[at.cross],
      ...(!spread && { justify: spots[at.main] === "start" ? null : spots[at.main] }),
    };
    onChange(next, "Change alignment");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const cells = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const at = Math.max(0, cells.indexOf(document.activeElement as HTMLButtonElement));
    const row = Math.min(2, Math.max(0, Math.floor(at / 3) + move[0]));
    const col = Math.min(2, Math.max(0, (at % 3) + move[1]));
    cells[row * 3 + col]?.focus();
    choose(row, col);
  };

  const vertical = dir === "column";
  return (
    <div className="screens-align">
      <div
        className="screens-pad"
        role="radiogroup"
        aria-label="Alignment"
        id={id}
        data-dir={dir}
        onKeyDown={onKeyDown}
      >
        {[0, 1, 2].flatMap((row) =>
          [0, 1, 2].map((col) => {
            const on = lit(row, col);
            return (
              // biome-ignore lint/a11y/useSemanticElements: a 2D pad; arrows move in both axes, which native radios don't
              <button
                key={`${row}-${col}`}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={cellWords(row, col)}
                tabIndex={row * 3 + col === focusAt ? 0 : -1}
                className="screens-pad-cell"
                data-on={on || undefined}
                onClick={() => choose(row, col)}
              >
                {on ? (
                  <span
                    className="screens-pad-bars"
                    data-dir={dir}
                    data-cross={stretched ? "stretch" : spots[cross]}
                  >
                    <span />
                    <span />
                    <span />
                  </span>
                ) : (
                  <span className="screens-pad-dot" />
                )}
              </button>
            );
          }),
        )}
      </div>
      <div className="screens-align-spread">
        <GlyphButton
          label="Space between"
          glyph={vertical ? "align-vertical-space-between" : "align-horizontal-space-between"}
          pressed={justify === "between"}
          onPress={() =>
            onChange({ justify: justify === "between" ? null : "between" }, "Change distribution")
          }
        />
        <GlyphButton
          label="Stretch children"
          glyph={vertical ? "stretch-horizontal" : "stretch-vertical"}
          pressed={stretched}
          onPress={() => onChange({ align: stretched ? "start" : null }, "Change alignment")}
        />
      </div>
    </div>
  );
}
