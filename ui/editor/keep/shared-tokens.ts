// Tokens a proposal changes that screens use, so the bar can say a shared value moves:
// "color.accent (used on 3 screens)". Plain values in and out, tested without a window.
import { screensUsing } from "../../../src/model/components.js";
import type { DesignFile } from "../../../src/model/types.js";
import { findUses } from "../../../src/model/uses.js";

export type SharedToken = { readonly name: string; readonly screens: number };

/** Each token whose value the proposal changes, with how many screens use it, most used first. */
export function sharedTokens(current: DesignFile, proposed: DesignFile): readonly SharedToken[] {
  const names = Object.keys(proposed.tokens.set).filter(
    (name) =>
      current.tokens.set[name] !== undefined &&
      JSON.stringify(current.tokens.set[name]) !== JSON.stringify(proposed.tokens.set[name]),
  );
  return names
    .map((name) => {
      const uses = findUses(proposed, { kind: "token", key: name });
      // A screen counts once, whether it uses the token itself or through a component.
      const screens = new Set([
        ...uses.flatMap((use) => (use.screen ? [use.screen] : [])),
        ...screensUsing(
          proposed,
          new Set(uses.flatMap((use) => (use.component ? [use.component] : []))),
        ),
      ]);
      return { name, screens: screens.size };
    })
    .filter((token) => token.screens > 0)
    .sort((a, b) => b.screens - a.screens || a.name.localeCompare(b.name));
}

/** "color.accent (used on 3 screens)". */
export function sharedWords(token: SharedToken): string {
  return `${token.name} (used on ${token.screens} ${token.screens === 1 ? "screen" : "screens"})`;
}
