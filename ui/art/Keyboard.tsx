// The on-screen keyboard drawn over a phone's lower edge: plain keys, no OS chrome.
// Light or dark with the mode; the home-indicator strip stays under it.
import type { CSSProperties } from "react";
import { keyboardPaint } from "../../src/model/paint.js";
import { familyStack } from "../../src/model/style.js";

const rows: readonly (readonly string[])[] = [
  [..."qwertyuiop"],
  [..."asdfghjkl"],
  ["⇧", ..."zxcvbnm", "⌫"],
  ["123", "space", "return"],
];
const wide: Readonly<Record<string, number>> = {
  "⇧": 1.4,
  "⌫": 1.4,
  "123": 2.4,
  return: 2.4,
  space: 5.2,
};
const modifiers = new Set(["⇧", "⌫", "123", "return"]);

export function Keyboard({
  height,
  bottom,
  mode,
}: {
  readonly height: number;
  readonly bottom: number;
  readonly mode: string;
}) {
  const paint = /dark|night/i.test(mode) ? keyboardPaint.dark : keyboardPaint.light;
  const frame: CSSProperties = {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height,
    zIndex: 30,
    display: "flex",
    flexDirection: "column",
    gap: 11,
    padding: `10px 4px ${bottom + 6}px`,
    background: paint.ground,
    fontFamily: familyStack("Inter"),
    color: paint.ink,
    pointerEvents: "none",
  };
  return (
    <div className="screens-keyboard" style={frame} aria-hidden="true" data-keyboard="">
      <div style={{ height: 26 }} />
      {rows.map((row, index) => (
        <div
          key={row.join("")}
          style={{
            display: "flex",
            gap: 6,
            flex: 1,
            padding: index === 1 ? "0 18px" : 0,
          }}
        >
          {row.map((key) => (
            <span
              key={key}
              style={{
                flex: wide[key] ?? 1,
                minWidth: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 5,
                background: modifiers.has(key) ? paint.mod : paint.key,
                boxShadow: `0 1px 0 ${paint.edge}`,
                fontSize: key.length > 1 && key !== "⇧" && key !== "⌫" ? 15 : 21,
                lineHeight: 1,
              }}
            >
              {key === "space" ? "" : key}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
