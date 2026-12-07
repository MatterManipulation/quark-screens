// Tokens a proposal changes that screens use, so the bar can say a shared value moves:
// "color.accent (used on 3 screens)". Plain values in and out, tested without a window.
import { screensUsing } from "../../../src/model/components.js";
import { effectiveTokens, withLibraries } from "../../../src/model/library-view.js";
import type { DesignFile } from "../../../src/model/types.js";
import { findUses } from "../../../src/model/uses.js";

export type SharedToken = { readonly name: string; readonly screens: number };

/** Each token whose value the proposal changes, with how many screens use it, most used first. */
export function sharedTokens(current: DesignFile, proposed: DesignFile): readonly SharedToken[] {
  const currentTokens = effectiveTokens(current).set;
  const proposedTokens = effectiveTokens(proposed).set;
  const proposedView = withLibraries(proposed);
  const names = Object.keys(proposedTokens).filter(
    (name) =>
      currentTokens[name] !== undefined &&
      JSON.stringify(currentTokens[name]) !== JSON.stringify(proposedTokens[name]),
  );
  return names
    .map((name) => {
      const uses = findUses(proposedView, { kind: "token", key: name });
      // A screen counts once, whether it uses the token itself or through a component.
      const screens = new Set([
        ...uses.flatMap((use) => (use.screen ? [use.screen] : [])),
        ...screensUsing(
          proposedView,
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
