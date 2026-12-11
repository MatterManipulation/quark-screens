// What `outline find` answers: what the search means, where it is used by name and count,
// then each use, paged inside the byte budget.

import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import { screenById } from "./model/edit.js";
import { effectiveComponents, effectiveTokens } from "./model/library-view.js";
import type { DesignFile } from "./model/types.js";
import { classify, findUses, type Query, type Use } from "./model/uses.js";

type Row = {
  readonly at: string;
  readonly state?: string;
  readonly variant?: string;
  readonly field: string;
  readonly text?: string;
};

const row = (use: Use): Row => ({
  at: `${use.screen ?? use.component}/${use.layer}`,
  ...(use.state && { state: use.state }),
  ...(use.variant && { variant: use.variant }),
  field: use.field,
  ...(use.text && { text: use.text }),
});

export type FindAnswer = {
  readonly find: string;
  readonly kind: string;
  readonly uses: number;
  readonly where?: Readonly<Record<string, number>>;
  readonly hint?: string;
  readonly matches?: readonly Row[];
  readonly more?: string;
  readonly cursor?: number;
  readonly change?: string;
};

const idLike = /^[\w.-]+$/;

/** Why nothing matched: an ID that names nothing here says so, with a linked one it may mean. */
function nothingHint(file: DesignFile, find: string, query: Query): string {
  if (query.kind === "token" && !Object.hasOwn(effectiveTokens(file).set, query.key))
    return `No token {${query.key}} here; read tokens for names.`;
  if (query.kind !== "text" || !idLike.test(find.trim()))
    return "Nothing uses it. Words match text, placeholders and names read aloud; {token}, a component or a picture ID match those.";
  const id = find.trim();
  if (Object.hasOwn(effectiveTokens(file).set, id))
    return `${id} is a token; find {${id}} for its uses.`;
  if (screenById(file, id)) return `${id} is a screen; no words match it.`;
  const near = Object.keys(effectiveComponents(file) ?? {}).filter((name) =>
    name.endsWith(`.${id}`),
  );
  return near.length
    ? `No component ${id} here; linked: ${near.join(", ")}.`
    : `No component, screen, token or picture ${id} here, and no words match it.`;
}

/** Names and counts first, then the uses from `cursor`. */
export function findAnswer(file: DesignFile, find: string, cursor = 0): FindAnswer {
  const query = classify(file, find);
  const uses = findUses(file, query);
  const counts = new Map<string, number>();
  for (const use of uses) {
    const name = use.screen
      ? (screenById(file, use.screen)?.name ?? use.screen)
      : `${effectiveComponents(file)?.[use.component ?? ""]?.name ?? use.component} (component)`;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const head = {
    find,
    kind: query.kind,
    uses: uses.length,
    ...(uses.length > 0 && { where: Object.fromEntries(counts) }),
  };
  if (!uses.length) return { ...head, hint: nothingHint(file, find, query) };
  const rows = uses.map(row);
  const room = answerBudget - sizeOf(head) - pageNote;
  const { taken, next } = fitting(rows, cursor, room, sizeOf);
  return {
    ...head,
    matches: taken,
    ...(next !== undefined && {
      more: `More uses follow; outline find again with cursor ${next}.`,
      cursor: next,
    }),
    ...(query.kind === "text" || query.kind === "token"
      ? {
          change: `Change them all with edit op replace (find, with${query.kind === "token" ? " a {token}" : ""}).`,
        }
      : {}),
  };
}
