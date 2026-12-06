// Colours that belong to designs and pictures, not to Screens' own window.
// The window itself paints only with Matter's variables.

/** The sheet behind a grid of pictures, and its captions. */
export const pictureSheet = { ground: "#e9e9e7", ink: "#3a3a38" } as const;

/** `look` against with boxes: our layers over the reference. Frames quiet, leaves and their
 * labels strong, the layers nearest a difference loudest, text baselines apart. */
export const pictureBoxes = {
  frame: "#3b6fd8",
  leaf: "#c2255c",
  named: "#e8590c",
  baseline: "#0ca678",
  label: "#ffffff",
} as const;

/** What a picture sits on when the design leaves a pixel empty. */
export const pictureBlank = "#ffffff";

/** Neutral starting paints for layers a person adds by hand. */
export const starterPaint = {
  ground: "#ffffff",
  fill: "rgba(127,127,127,0.12)",
  stroke: "rgba(127,127,127,0.5)",
  colour: "#888888",
  missing: "rgba(127,127,127,0.18)",
} as const;

/** The drawn on-screen keyboard: a plain set of keys, light or dark with the mode. */
export const keyboardPaint = {
  light: { ground: "#d2d4da", key: "#ffffff", mod: "#abb0ba", ink: "#1c1c1e", edge: "#898a8d" },
  dark: { ground: "#2b2b2d", key: "#646467", mod: "#434346", ink: "#f4f4f5", edge: "#000000" },
} as const;
