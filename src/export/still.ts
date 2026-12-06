// A still: one screen in one state and mode, drawn by the same capture path `look` uses
// (font-true), at 1× or 2×, as PNG or WebP. Planning and naming are pure; drawing isn't.
import { lookPlan } from "../look.js";
import { screenById } from "../model/edit.js";
import type { DesignFile } from "../model/types.js";
import type { PictureCase } from "../pictures.js";
import { fileName } from "./names.js";

export type StillFormat = "png" | "webp";
export type StillInput = {
  readonly screen?: string;
  readonly state?: string;
  readonly mode?: string;
  readonly scale?: 1 | 2;
  readonly format?: StillFormat;
};

export type StillPlan =
  | { readonly gone: "screen" | "state"; readonly name: string }
  | {
      readonly gone?: undefined;
      readonly file: DesignFile;
      readonly case: PictureCase;
      readonly scale: 1 | 2;
      readonly format: StillFormat;
      /** The name a save starts with: "Sprout · Welcome · Failed@2x.png". */
      readonly name: string;
    };

export function stillPlan(doc: DesignFile, title: string, input: StillInput): StillPlan {
  if (input.state === "all" || input.mode === "all") return { gone: "state", name: "all" };
  const plan = lookPlan(doc, { screen: input.screen, state: input.state, mode: input.mode });
  if (plan.gone === "screen" || plan.gone === "state") return { gone: plan.gone, name: plan.name };
  const found = plan.gone === undefined ? plan.cases[0] : undefined;
  if (plan.gone !== undefined || !found) return { gone: "screen", name: input.screen ?? "" };
  const screen = screenById(doc, found.screen);
  const state = screen?.states?.find((item) => item.id === found.state)?.name;
  const scale = input.scale ?? 2;
  const format = input.format ?? "png";
  const shownMode = found.mode !== (screen?.mode ?? doc.tokens.modes[0]) ? found.mode : undefined;
  const words = [title, screen?.name, state, shownMode].filter(Boolean).join(" · ");
  return {
    file: plan.file,
    case: found,
    scale,
    format,
    name: `${fileName(words)}${scale === 2 ? "@2x" : ""}.${format}`,
  };
}

/** Bytes in plain units: "412 KB", "1.6 MB". */
export function plainBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A still's extension must name its format, so the file opens as what it is. */
export function withExtension(path: string, format: StillFormat): string {
  return path.toLowerCase().endsWith(`.${format}`) ? path : `${path}.${format}`;
}
