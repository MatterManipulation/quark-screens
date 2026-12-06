// Token sets a new file can start from. Each is light and dark, named by role,
// so a whole design re-themes by editing a few swatches.
import type { DesignFile, Token, Tokens } from "./types.js";

const c = (light: string, dark: string): Token => ({ type: "color", modes: { light, dark } });
const d = (value: number): Token => ({ type: "dimension", value });
/** A type style; its family names a font token, so changing the font restyles them all. */
const t = (
  family: `{font.${string}}`,
  size: number,
  weight: number,
  leading: number,
  tracking?: number,
): Token => ({
  type: "typography",
  value: { family, size, weight, leading, ...(tracking !== undefined && { tracking }) },
});
const s = (value: string): Token => ({ type: "shadow", value });
const f = (value: string): Token => ({ type: "fontFamily", value });

const spacing = {
  "space.1": d(4),
  "space.2": d(8),
  "space.3": d(12),
  "space.4": d(16),
  "space.5": d(20),
  "space.6": d(24),
  "space.8": d(32),
  "space.10": d(40),
  "space.12": d(48),
};

export const starters = {
  neutral: {
    label: "Neutral",
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.ground": c("#fafaf9", "#141414"),
        "color.surface": c("#ffffff", "#1d1d1d"),
        "color.raised": c("#f2f2f0", "#262626"),
        "color.text": c("#161616", "#ededed"),
        "color.text-muted": c("#5c5c5a", "#a3a3a3"),
        "color.line": c("#e2e2df", "#333333"),
        "color.accent": c("#2f5bea", "#7c9cff"),
        "color.on-accent": c("#ffffff", "#0b1020"),
        "color.danger": c("#c42b2b", "#ff7a7a"),
        "color.ok": c("#1f7a3a", "#74d68f"),
        ...spacing,
        "radius.sm": d(4),
        "radius.md": d(8),
        "radius.lg": d(16),
        "radius.full": d(999),
        "font.sans": f("Inter"),
        "type.display": t("{font.sans}", 34, 700, 1.15, -0.02),
        "type.title": t("{font.sans}", 24, 650, 1.2, -0.01),
        "type.heading": t("{font.sans}", 18, 600, 1.3),
        "type.body": t("{font.sans}", 15, 400, 1.5),
        "type.label": t("{font.sans}", 14, 500, 1.3),
        "type.caption": t("{font.sans}", 12, 400, 1.4),
        "shadow.raised": s("0 1 2 0 rgba(0,0,0,0.06), 0 8 24 -6 rgba(0,0,0,0.12)"),
      },
    },
  },
  matter: {
    label: "Matter",
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.backdrop": c("#d7d8dc", "#0e0e14"),
        "color.window": c("#eff1f5", "#1a1b26"),
        "color.raised": c("#e5e7ed", "#232431"),
        "color.sunken": c("#e3e4e8", "#13141c"),
        "color.border": c("#c8cad3", "#3c3f50"),
        "color.border-subtle": c("#dbdee4", "#2b2d3b"),
        "color.text": c("#4c4f69", "#a9b1d6"),
        "color.text-strong": c("#4c4f69", "#c0caf5"),
        "color.text-secondary": c("#575a73", "#a9b1d6"),
        "color.text-faint": c("#5a5c75", "#959cbe"),
        "color.accent": c("#3759a8", "#7aa2f7"),
        "color.on-accent": c("#ffffff", "#000000"),
        "color.accent-wash": c("#3759a81a", "#7aa2f71a"),
        "color.accent-tint": c("#3759a829", "#7aa2f729"),
        "color.ok": c("#2a681c", "#9ece6a"),
        "color.warn": c("#7b4e10", "#e0af68"),
        // Matter's own mixes: the away card (wash over raised, line over border-subtle),
        // the Restart button (tint); the pressed card (wash) and the chosen result (tint).
        "color.warn-wash": c("#dfdee0", "#2e2c34"),
        "color.warn-line": c("#c0b6a9", "#5e5148"),
        "color.warn-tint": c("#7b4e1038", "#e0af6838"),
        "color.danger": c("#b30d30", "#f7768e"),
        "color.danger-line": c("#b30d304d", "#f7768e4d"),
        "color.info": c("#1852c4", "#7aa2f7"),
        "color.selection": c("#4c4f691a", "#a9b1d61a"),
        "color.hover": c("#4c4f6914", "#a9b1d614"),
        "color.hairline": c("#4c4f691f", "#a9b1d61f"),
        "color.glass": c("#eff1f580", "#1a1b2680"),
        "color.compact-glass": c("#e6e9ef99", "#23243199"),
        "color.tint": c("#4c4f690d", "#a9b1d60d"),
        "color.scrim": c("rgba(0,0,0,0.54)", "rgba(0,0,0,0.54)"),
        ...spacing,
        "radius.sm": d(4),
        "radius.md": d(8),
        "radius.lg": d(12),
        "radius.pill": d(999),
        "radius.window": d(18),
        "font.sans": f("Instrument Sans"),
        "font.mono": f("JetBrains Mono"),
        "type.title": t("{font.sans}", 26, 600, 1.2),
        "type.body": t("{font.sans}", 15, 400, 1.5),
        "type.button": t("{font.sans}", 14, 500, 1.2),
        "type.field": t("{font.sans}", 16, 400, 1.3),
        "type.digits": t("{font.mono}", 46, 600, 1.2, 0.2),
        "type.page-title": t("{font.sans}", 14, 600, 1.3),
        "type.section": t("{font.sans}", 15, 600, 1.3),
        "type.row": t("{font.sans}", 14, 400, 1.4),
        "type.row-name": t("{font.sans}", 13, 500, 1.4),
        "type.note": t("{font.sans}", 13, 400, 1.45),
        "type.small": t("{font.sans}", 12, 400, 1.45),
        "type.control": t("{font.sans}", 12.5, 500, 1.2),
        "shadow.small": s("0 2 8 0 rgba(0,0,0,0.22)"),
        "shadow.raised": s("0 12 32 0 rgba(0,0,0,0.4)"),
        "shadow.over": s("0 24 60 0 rgba(0,0,0,0.45)"),
      },
    },
  },
  android: {
    label: "Android look",
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.primary": c("#6750a4", "#d0bcff"),
        "color.on-primary": c("#ffffff", "#381e72"),
        "color.primary-container": c("#eaddff", "#4f378b"),
        "color.on-primary-container": c("#21005d", "#eaddff"),
        "color.secondary-container": c("#e8def8", "#4a4458"),
        "color.surface": c("#fef7ff", "#141218"),
        "color.surface-container": c("#f3edf7", "#211f26"),
        "color.surface-container-high": c("#ece6f0", "#2b2930"),
        "color.on-surface": c("#1d1b20", "#e6e0e9"),
        "color.on-surface-variant": c("#49454f", "#cac4d0"),
        "color.outline": c("#79747e", "#938f99"),
        "color.outline-variant": c("#cac4d0", "#49454f"),
        "color.error": c("#b3261e", "#f2b8b5"),
        ...spacing,
        "radius.sm": d(8),
        "radius.md": d(12),
        "radius.lg": d(16),
        "radius.xl": d(28),
        "radius.full": d(999),
        "font.sans": f("Roboto"),
        "type.headline": t("{font.sans}", 28, 400, 1.29),
        "type.title": t("{font.sans}", 22, 400, 1.27),
        "type.title-small": t("{font.sans}", 14, 500, 1.43, 0.007),
        "type.body": t("{font.sans}", 16, 400, 1.5, 0.03),
        "type.body-small": t("{font.sans}", 14, 400, 1.43, 0.018),
        "type.label": t("{font.sans}", 14, 500, 1.43, 0.007),
        "shadow.level1": s("0 1 2 0 rgba(0,0,0,0.3), 0 1 3 1 rgba(0,0,0,0.15)"),
      },
    },
  },
} as const satisfies Record<string, { label: string; tokens: Tokens }>;

export type StarterName = keyof typeof starters;
export const starterNames = Object.keys(starters) as StarterName[];

/** Ground and text tokens each starter's blank screen uses. */
const grounds: Record<StarterName, { fill: string; text: string }> = {
  neutral: { fill: "{color.ground}", text: "{color.text}" },
  matter: { fill: "{color.window}", text: "{color.text-strong}" },
  android: { fill: "{color.surface}", text: "{color.on-surface}" },
};

export function blankFile(starter: StarterName, w = 390, h: number | "hug" = 844): DesignFile {
  const ground = grounds[starter];
  return {
    format: 2,
    tokens: starters[starter].tokens as Tokens,
    pages: [
      {
        id: "page-1",
        name: "Page 1",
        screens: [
          {
            id: "screen-1",
            name: "Screen 1",
            w,
            h,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              dir: "column",
              pad: 24,
              gap: 16,
              fill: ground.fill,
              children: [],
            },
          },
        ],
      },
    ],
    start: { screen: "screen-1" },
  };
}

export function groundOf(starter: StarterName) {
  return grounds[starter];
}
