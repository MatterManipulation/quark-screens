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
  ink: "#111111",
  accent: "#2563eb",
  accentGlow: "rgba(59,130,246,0.35)",
  clear: "rgba(0,0,0,0)",
  fill: "rgba(127,127,127,0.12)",
  stroke: "rgba(127,127,127,0.5)",
  colour: "#888888",
  missing: "rgba(127,127,127,0.18)",
  sheenFill: "linear-gradient(180deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 100%)",
  dropShadow: "0 6 16 rgba(0,0,0,0.18)",
  controlShadow: "0 1px 2px rgba(0,0,0,0.16)",
  briefText: "rgba(127,127,127,0.78)",
  font: "Inter, sans-serif",
} as const;

/** Curated elevation and glow presets for the Effects Shadow menu. */
export const shadowPresetList = [
  { id: "preset:subtle", label: "Subtle", value: "0 1 2 0 rgba(0,0,0,0.06)" },
  {
    id: "preset:card",
    label: "Card",
    value: "0 2 8 -1 rgba(0,0,0,0.08), 0 1 2 0 rgba(0,0,0,0.04)",
  },
  {
    id: "preset:floating",
    label: "Floating",
    value: "0 12 32 -4 rgba(0,0,0,0.16), 0 4 8 -2 rgba(0,0,0,0.06)",
  },
  { id: "preset:dramatic", label: "Dramatic", value: "0 24 48 -8 rgba(0,0,0,0.28)" },
  { id: "preset:inset", label: "Inset", value: "inset 0 1 2 0 rgba(0,0,0,0.12)" },
] as const;

/** The drawn on-screen keyboard: a plain set of keys, light or dark with the mode. */
export const keyboardPaint = {
  light: { ground: "#d2d4da", key: "#ffffff", mod: "#abb0ba", ink: "#1c1c1e", edge: "#898a8d" },
  dark: { ground: "#2b2b2d", key: "#646467", mod: "#434346", ink: "#f4f4f5", edge: "#000000" },
} as const;
