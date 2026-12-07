// Pure token transforms for the Inspector's Style dials: Palette, Font pairings, Corners,
// and Density. Zero persisted dial metadata — every change is a single `{ op: "tokens" }`
// batch that maps cleanly across existing token naming schemes and undoes in one step.
import type { Op } from "./edit.js";
import { type StarterName, starters } from "./starters.js";
import { tokenValue } from "./tokens.js";
import type { Token, Tokens, TokenValue, Typography } from "./types.js";

// ─── Palettes ────────────────────────────────────────────────────────────────

export type PalettePreset = {
  readonly id: StarterName;
  readonly label: string;
  readonly lightGround: string;
  readonly darkGround: string;
  readonly lightAccent: string;
  readonly darkAccent: string;
};

const paletteIds: readonly StarterName[] = [
  "neutral",
  "editorial",
  "botanical",
  "technical",
  "glass",
  "minimal",
];

function modeColor(tokens: Tokens, name: string, mode: string, fallback: string): string {
  const value = tokenValue(tokens, name, mode);
  return typeof value === "string" ? value : fallback;
}

export const palettePresets: readonly PalettePreset[] = paletteIds.map((id) => {
  const t = starters[id].tokens as Tokens;
  return {
    id,
    label: starters[id].label,
    lightGround: modeColor(t, "color.ground", "light", "#ffffff"),
    darkGround: modeColor(t, "color.ground", "dark", "#141414"),
    lightAccent: modeColor(t, "color.accent", "light", "#2f5bea"),
    darkAccent: modeColor(t, "color.accent", "dark", "#7c9cff"),
  };
});

const neutralRoles: Readonly<Record<string, readonly string[]>> = {
  "color.ground": ["color.ground"],
  "color.surface": ["color.surface"],
  "color.raised": ["color.raised"],
  "color.text": ["color.text"],
  "color.text-muted": ["color.text-muted"],
  "color.line": ["color.line"],
  "color.accent": ["color.accent"],
  "color.on-accent": ["color.on-accent"],
  "color.accent-soft": ["color.accent-soft"],
  "color.glass": ["color.glass"],
  "color.scrim": ["color.scrim"],
  "color.danger": ["color.danger"],
  "color.ok": ["color.ok"],
  "color.warn": ["color.warn"],
};

const matterRoles: Readonly<Record<string, readonly string[]>> = {
  "color.ground": ["color.window"],
  "color.surface": ["color.raised"],
  "color.raised": ["color.sunken"],
  "color.text": ["color.text", "color.text-strong"],
  "color.text-muted": ["color.text-secondary"],
  "color.line": ["color.border", "color.border-subtle"],
  "color.accent": ["color.accent"],
  "color.on-accent": ["color.on-accent"],
  "color.accent-soft": ["color.accent-wash"],
  "color.glass": ["color.glass"],
  "color.scrim": ["color.scrim"],
  "color.danger": ["color.danger"],
  "color.ok": ["color.ok"],
  "color.warn": ["color.warn"],
};

const androidRoles: Readonly<Record<string, readonly string[]>> = {
  "color.ground": ["color.surface"],
  "color.surface": ["color.surface-container"],
  "color.raised": ["color.surface-container-high"],
  "color.text": ["color.on-surface"],
  "color.text-muted": ["color.on-surface-variant"],
  "color.line": ["color.outline-variant"],
  "color.accent": ["color.primary"],
  "color.on-accent": ["color.on-primary"],
  "color.accent-soft": ["color.primary-container"],
  "color.danger": ["color.error"],
};

const isDarkModeName = (mode: string) => /(dark|night|dim|oled|midnight)/i.test(mode);

/** Single-op token update that applies a curated palette across the file's colour tokens. */
export function paletteOps(tokens: Tokens, id: StarterName): readonly Op[] {
  const source = starters[id].tokens as Tokens;
  const modes = tokens.modes;
  const set: Record<string, Token> = {};
  const existing = tokens.set;

  const packColor = (sourceKey: string): Token | undefined => {
    const srcToken = source.set[sourceKey];
    if (srcToken?.type !== "color") return undefined;
    if (modes.length <= 1) {
      const m = modes[0] ?? "light";
      const val = tokenValue(source, sourceKey, isDarkModeName(m) ? "dark" : "light");
      return typeof val === "string" ? { type: "color", value: val } : undefined;
    }
    const perMode: Record<string, string> = {};
    for (const m of modes) {
      const val = tokenValue(source, sourceKey, isDarkModeName(m) ? "dark" : "light");
      if (typeof val === "string") perMode[m] = val;
    }
    return Object.keys(perMode).length ? { type: "color", modes: perMode } : undefined;
  };

  const hasAndroid = Boolean(existing["color.primary"] && !existing["color.accent"]);
  const hasMatter = Boolean(existing["color.window"] && !existing["color.ground"]);
  const roles = hasAndroid ? androidRoles : hasMatter ? matterRoles : neutralRoles;

  for (const [role, aliases] of Object.entries(roles)) {
    const packed = packColor(role);
    if (!packed) continue;
    for (const alias of aliases) {
      if (
        existing[alias]?.type === "color" ||
        (!hasAndroid && !hasMatter && Object.keys(existing).length === 0)
      )
        set[alias] = packed;
    }
  }
  return Object.keys(set).length ? [{ op: "tokens", set }] : [];
}

/** Match the active palette preset by checking the file's light accent & ground colours. */
export function activePalette(tokens: Tokens): StarterName | undefined {
  const mode = tokens.modes.includes("light") ? "light" : (tokens.modes[0] ?? "light");
  const accent = String(
    tokenValue(tokens, "color.accent", mode) ?? tokenValue(tokens, "color.primary", mode) ?? "",
  ).toLowerCase();
  const ground = String(
    tokenValue(tokens, "color.ground", mode) ??
      tokenValue(tokens, "color.window", mode) ??
      tokenValue(tokens, "color.surface", mode) ??
      "",
  ).toLowerCase();
  for (const preset of palettePresets) {
    const expectedAccent = (mode === "dark" ? preset.darkAccent : preset.lightAccent).toLowerCase();
    const expectedGround = (mode === "dark" ? preset.darkGround : preset.lightGround).toLowerCase();
    if (accent === expectedAccent && ground === expectedGround) return preset.id;
  }
  return undefined;
}

// ─── Font Pairings ───────────────────────────────────────────────────────────

export type FontPairing = {
  readonly id: string;
  readonly label: string;
  readonly display: string;
  readonly sans: string;
  readonly mono: string;
};

export const fontPairings: readonly FontPairing[] = [
  {
    id: "editorial",
    label: "Editorial",
    display: "Instrument Serif",
    sans: "Newsreader",
    mono: "JetBrains Mono",
  },
  {
    id: "botanical",
    label: "Botanical",
    display: "Fraunces",
    sans: "DM Sans",
    mono: "JetBrains Mono",
  },
  {
    id: "technical",
    label: "Technical",
    display: "Bricolage Grotesque",
    sans: "Inter",
    mono: "Geist Mono",
  },
  {
    id: "glass",
    label: "Glass",
    display: "Plus Jakarta Sans",
    sans: "Plus Jakarta Sans",
    mono: "Geist Mono",
  },
  { id: "minimal", label: "Minimal", display: "Outfit", sans: "Inter", mono: "JetBrains Mono" },
  {
    id: "geometric",
    label: "Geometric",
    display: "Space Grotesk",
    sans: "Inter",
    mono: "JetBrains Mono",
  },
  {
    id: "matter",
    label: "Matter",
    display: "Instrument Sans",
    sans: "Instrument Sans",
    mono: "JetBrains Mono",
  },
];

const displayTypePattern = /(^|\.)(display|title|headline|hero)$/i;

export function fontPairingOps(tokens: Tokens, pairingId: string): readonly Op[] {
  const pairing = fontPairings.find((p) => p.id === pairingId);
  if (!pairing) return [];
  const set: Record<string, Token> = {
    "font.display": { type: "fontFamily", value: pairing.display },
    "font.sans": { type: "fontFamily", value: pairing.sans },
    "font.mono": { type: "fontFamily", value: pairing.mono },
  };
  // Re-bind any typography token whose display/title role still pointed at {font.sans}
  // or a hardcoded family so the pairing visibly transforms headlines immediately.
  for (const [name, token] of Object.entries(tokens.set)) {
    if (token.type !== "typography") continue;
    const wantsDisplay = displayTypePattern.test(name);
    const wantsMono = /(^|\.)(mono|code|digits)$/i.test(name);
    const desired = wantsMono ? "{font.mono}" : wantsDisplay ? "{font.display}" : "{font.sans}";
    let changed = false;
    let nextValue = token.value;
    if (token.value && typeof token.value === "object") {
      const typo = token.value as Typography;
      if (typo.family !== desired) {
        changed = true;
        nextValue = { ...typo, family: desired };
      }
    }
    let nextModes = token.modes;
    if (token.modes) {
      const updatedModes: Record<string, TokenValue> = {};
      for (const [m, val] of Object.entries(token.modes)) {
        if (val && typeof val === "object") {
          const typo = val as Typography;
          if (typo.family !== desired) {
            changed = true;
            updatedModes[m] = { ...typo, family: desired };
          } else updatedModes[m] = typo;
        } else if (val !== undefined) {
          // Preserve aliased or primitive mode entries (e.g. "{type.display}").
          updatedModes[m] = val;
        }
      }
      if (Object.keys(updatedModes).length) nextModes = updatedModes;
    }
    if (changed) {
      set[name] = {
        ...token,
        ...(nextValue !== undefined && { value: nextValue }),
        ...(nextModes !== undefined && { modes: nextModes }),
      };
    }
  }
  return [{ op: "tokens", set }];
}

export function activeFontPairing(tokens: Tokens): string {
  const mode = tokens.modes[0] ?? "light";
  const sans = String(tokenValue(tokens, "font.sans", mode) ?? "");
  const display = String(tokenValue(tokens, "font.display", mode) ?? sans);
  const found = fontPairings.find((p) => p.display === display && p.sans === sans);
  return found?.id ?? "";
}

// ─── Corners ─────────────────────────────────────────────────────────────────

export type CornerStop = "sharp" | "crisp" | "soft" | "round";

const cornerScales: Readonly<
  Record<CornerStop, { sm: number; md: number; lg: number; xl: number }>
> = {
  sharp: { sm: 0, md: 2, lg: 4, xl: 6 },
  crisp: { sm: 4, md: 8, lg: 12, xl: 18 },
  soft: { sm: 8, md: 14, lg: 20, xl: 28 },
  round: { sm: 12, md: 20, lg: 28, xl: 36 },
};

export const cornerOptions: readonly { value: CornerStop; label: string }[] = [
  { value: "sharp", label: "Sharp" },
  { value: "crisp", label: "Crisp" },
  { value: "soft", label: "Soft" },
  { value: "round", label: "Round" },
];

export function cornersOps(tokens: Tokens, stop: CornerStop): readonly Op[] {
  const scale = cornerScales[stop];
  const mode = tokens.modes[0] ?? "light";
  const set: Record<string, Token> = {};
  for (const [name, token] of Object.entries(tokens.set)) {
    if (!name.startsWith("radius.") || token.type !== "dimension") continue;
    const suffix = name.slice("radius.".length).toLowerCase();
    // Preserve explicit zero / none and pill / full tokens (>= 999).
    if (suffix === "none" || suffix === "full" || suffix === "pill") continue;
    const current = tokenValue(tokens, name, mode);
    if (typeof current === "number" && (current === 0 || current >= 999)) continue;
    const next =
      suffix === "sm" || suffix === "xs"
        ? scale.sm
        : suffix === "md"
          ? scale.md
          : suffix === "lg"
            ? scale.lg
            : suffix === "xl" || suffix === "window"
              ? scale.xl
              : scale.md;
    if (token.modes) {
      const modes: Record<string, number> = {};
      for (const [m, raw] of Object.entries(token.modes)) {
        modes[m] = typeof raw === "number" && (raw === 0 || raw >= 999) ? raw : next;
      }
      set[name] = { type: "dimension", modes };
    } else {
      set[name] = { type: "dimension", value: next };
    }
  }
  return Object.keys(set).length ? [{ op: "tokens", set }] : [];
}

export function activeCorners(tokens: Tokens): CornerStop {
  const mode = tokens.modes[0] ?? "light";
  const md = tokenValue(tokens, "radius.md", mode);
  const val = typeof md === "number" ? md : 8;
  if (val <= 3) return "sharp";
  if (val <= 10) return "crisp";
  if (val <= 17) return "soft";
  return "round";
}

// ─── Density (Spacing) ───────────────────────────────────────────────────────

export type DensityStop = "compact" | "default" | "airy";

const canonicalSpace: Readonly<Record<string, number>> = {
  "space.1": 4,
  "space.2": 8,
  "space.3": 12,
  "space.4": 16,
  "space.5": 20,
  "space.6": 24,
  "space.8": 32,
  "space.10": 40,
  "space.12": 48,
};

const densityScale: Readonly<Record<DensityStop, number>> = {
  compact: 0.8,
  default: 1,
  airy: 1.25,
};

export const densityOptions: readonly { value: DensityStop; label: string }[] = [
  { value: "compact", label: "Compact" },
  { value: "default", label: "Default" },
  { value: "airy", label: "Airy" },
];

export function densityOps(tokens: Tokens, stop: DensityStop): readonly Op[] {
  const factor = densityScale[stop];
  const set: Record<string, Token> = {};
  for (const [name, base] of Object.entries(canonicalSpace)) {
    if (tokens.set[name]?.type === "dimension") {
      set[name] = { type: "dimension", value: Math.max(1, Math.round(base * factor)) };
    }
  }
  return Object.keys(set).length ? [{ op: "tokens", set }] : [];
}

export function activeDensity(tokens: Tokens): DensityStop {
  const mode = tokens.modes[0] ?? "light";
  const s4 = tokenValue(tokens, "space.4", mode);
  const val = typeof s4 === "number" ? s4 : 16;
  if (val <= 14) return "compact";
  if (val >= 19) return "airy";
  return "default";
}

// ─── Starter Preview Swatches (for NewFileDialog) ────────────────────────────

export type StarterPreview = {
  readonly id: StarterName;
  readonly label: string;
  readonly tagline: string;
  readonly ground: string;
  readonly surface: string;
  readonly text: string;
  readonly accent: string;
  readonly line: string;
  readonly displayFont: string;
  readonly radius: number;
};

export const starterPreviews: readonly StarterPreview[] = (
  Object.keys(starters) as StarterName[]
).map((id) => {
  const entry = starters[id];
  const t = entry.tokens as Tokens;
  const pick = (names: readonly string[], fallback: string) => {
    for (const name of names) {
      const v = tokenValue(t, name, "light");
      if (typeof v === "string") return v;
    }
    return fallback;
  };
  const rad = tokenValue(t, "radius.md", "light");
  return {
    id,
    label: entry.label,
    tagline: entry.tagline,
    ground: pick(["color.ground", "color.window", "color.surface"], "#ffffff"),
    surface: pick(["color.surface", "color.raised", "color.surface-container"], "#f5f5f5"),
    text: pick(["color.text", "color.text-strong", "color.on-surface"], "#161616"),
    accent: pick(["color.accent", "color.primary"], "#2f5bea"),
    line: pick(["color.line", "color.border", "color.outline-variant"], "#e2e2df"),
    displayFont: pick(["font.display", "font.sans"], "Inter"),
    radius: typeof rad === "number" ? Math.min(rad, 12) : 8,
  };
});
