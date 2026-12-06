// What the proposal bar says a change does, in the person's words: the screens it changes and
// the shared tokens it moves ("Welcome and color.accent (used on 3 screens)"), or, when it
// touches no screen, which parts of the file. Plain values in and out, tested without a window.
import { screenById } from "../../../src/model/edit.js";
import type { DesignFile } from "../../../src/model/types.js";
import type { OptionWire } from "../../../src/service.js";
import { sharedTokens, sharedWords } from "./shared-tokens.js";

/** Names in a line: "A", "A and B", "A, B and C". */
function joined(names: readonly string[]): string {
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : (names[0] ?? "");
}

/** Screens named in a line: the first few, then how many more. */
export function nameList(names: readonly string[]): string {
  return names.length > 3
    ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
    : joined(names);
}

/** What a change touching no screen did. */
function otherChange(current: DesignFile, proposed: DesignFile, tokens: number): string {
  const differs = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  const parts = [
    tokens > 0 && "tokens",
    differs(current.components, proposed.components) && "components",
    differs(current.links, proposed.links) && "links",
    differs(current.assets, proposed.assets) && "pictures",
    differs(current.data, proposed.data) && "sample data",
    differs(current.checks, proposed.checks) && "checks",
    differs(current.brief, proposed.brief) && "brief",
    differs(
      current.pages.map((p) => p.name),
      proposed.pages.map((p) => p.name),
    ) && "pages",
  ].filter((part): part is string => typeof part === "string");
  return parts.length > 0 ? `the file's ${nameList(parts)}` : "the file's settings";
}

/** Shared tokens named at most this many at once. */
const TOKENS_NAMED = 2;

/** What the picked option changes: its screens, then the shared tokens it moves. */
export function changedIn(option: OptionWire, current: DesignFile, proposed: DesignFile): string {
  const names = option.screens.map(
    (id) => screenById(proposed, id)?.name ?? screenById(current, id)?.name ?? id,
  );
  const shared = sharedTokens(current, proposed);
  if (names.length === 0 && shared.length === 0)
    return otherChange(current, proposed, option.tokens);
  const screens =
    names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more screens`] : names;
  const tokens = shared.slice(0, TOKENS_NAMED).map(sharedWords);
  const more = shared.length - TOKENS_NAMED;
  return joined([
    ...screens,
    ...tokens,
    ...(more > 0 ? [`${more} more ${more === 1 ? "token" : "tokens"}`] : []),
  ]);
}
