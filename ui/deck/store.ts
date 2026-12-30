// One owner for an open review deck's state (index, answers, sides), keyed by file, proposal
// and proposal revision so the chat card, side pane and window share the same review. Nothing
// is persisted; entries clear when that revision is gone. The comments being typed are apart
// (`../drafts.ts`): they last through a proposal's revisions, and typing never re-renders art
// (Decision 11).
import type { CardWire } from "../../src/service.js";
import { dropDrafts } from "../drafts.js";
import { type DeckAction, type DeckState, deckReducer, initialDeckState } from "./state.js";

type FileEntry = {
  readonly key: string;
  state: DeckState;
};

const EMPTY_STATE: DeckState = { key: "", index: 0, answers: {}, sideByCard: {} };

const entries = new Map<string, FileEntry>();
const listeners = new Map<string, Set<() => void>>();

function notify(file: string): void {
  for (const listener of listeners.get(file) ?? []) listener();
}

export function deckKeyOf(file: string, proposalId: string, proposalRev: number): string {
  return `${file}/${proposalId}/${proposalRev}`;
}

export function subscribeDeck(file: string, listener: () => void): () => void {
  const set = listeners.get(file) ?? new Set();
  listeners.set(file, set);
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(file);
  };
}

/** Snapshot for `useSyncExternalStore`: stable reference when nothing changed. */
export function getDeckSnapshot(file: string, key: string): DeckState {
  if (!key) return EMPTY_STATE;
  const entry = entries.get(file);
  return entry && entry.key === key ? entry.state : EMPTY_STATE;
}

/** Sync the file's entry to the current proposal revision (clearing any older revision).
 * `jumpCard` moves the active card only when explicitly opening or navigating, never on refresh. */
export function syncDeck(
  file: string,
  key: string | undefined,
  cards: readonly CardWire[],
  jumpCard?: string,
): void {
  if (!key) {
    clearDeck(file);
    return;
  }
  const existing = entries.get(file);
  if (!existing || existing.key !== key) {
    entries.set(file, { key, state: initialDeckState(key, cards, jumpCard) });
    notify(file);
    return;
  }
  let next = deckReducer(existing.state, { type: "sync", key, cards });
  if (jumpCard) {
    const idx = cards.findIndex((card) => card.id === jumpCard);
    if (idx >= 0 && idx !== next.index) {
      next = deckReducer(next, { type: "jump", index: idx, count: cards.length });
    }
  }
  if (next !== existing.state) {
    existing.state = next;
    notify(file);
  }
}

export function dispatchDeck(
  file: string,
  key: string,
  cards: readonly CardWire[],
  action: DeckAction,
): DeckState {
  let entry = entries.get(file);
  if (!entry || entry.key !== key) {
    entry = { key, state: initialDeckState(key, cards) };
    entries.set(file, entry);
  }
  const next = deckReducer(entry.state, action);
  if (next !== entry.state) {
    entry.state = next;
    notify(file);
  }
  return entry.state;
}

/** Clear a file's deck entry: with `key`, only if it still matches; without, as its change is
 * gone, the comments typed on it too. */
export function clearDeck(file: string, key?: string): void {
  if (key === undefined) dropDrafts(`card/${file}/`);
  const entry = entries.get(file);
  if (!entry || (key !== undefined && entry.key !== key)) return;
  entries.delete(file);
  notify(file);
}
