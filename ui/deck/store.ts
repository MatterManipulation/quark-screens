// One owner for an open review deck's state (index, answers, sides, comment drafts),
// keyed by file, proposal and proposal revision so the chat card, side pane and window
// share the same review. Nothing is persisted; entries clear when that revision is gone.
// Draft changes notify only comment-control listeners so typing never re-renders art (Decision 11).
import type { CardWire } from "../../src/service.js";
import { type DeckAction, type DeckState, deckReducer, initialDeckState } from "./state.js";

type FileEntry = {
  readonly key: string;
  state: DeckState;
  readonly drafts: Map<string, string>;
};

const EMPTY_STATE: DeckState = { key: "", index: 0, answers: {}, sideByCard: {} };

const entries = new Map<string, FileEntry>();
const listeners = new Map<string, Set<() => void>>();
const draftListeners = new Map<string, Set<() => void>>();

function notify(map: Map<string, Set<() => void>>, file: string): void {
  const set = map.get(file);
  if (!set) return;
  for (const listener of set) listener();
}

function subscribe(map: Map<string, Set<() => void>>, file: string, listener: () => void) {
  let set = map.get(file);
  if (!set) {
    set = new Set();
    map.set(file, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) map.delete(file);
  };
}

export function deckKeyOf(file: string, proposalId: string, proposalRev: number): string {
  return `${file}/${proposalId}/${proposalRev}`;
}

export function subscribeDeck(file: string, listener: () => void): () => void {
  return subscribe(listeners, file, listener);
}

/** Subscribe only to comment draft edits (used by DeckControls so typing never re-renders art). */
export function subscribeDeckDraft(file: string, listener: () => void): () => void {
  return subscribe(draftListeners, file, listener);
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
    if (entries.delete(file)) {
      notify(listeners, file);
      notify(draftListeners, file);
    }
    return;
  }
  const existing = entries.get(file);
  if (!existing || existing.key !== key) {
    entries.set(file, {
      key,
      state: initialDeckState(key, cards, jumpCard),
      drafts: new Map(),
    });
    notify(listeners, file);
    notify(draftListeners, file);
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
    notify(listeners, file);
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
    entry = { key, state: initialDeckState(key, cards), drafts: new Map() };
    entries.set(file, entry);
  }
  const next = deckReducer(entry.state, action);
  if (next !== entry.state) {
    entry.state = next;
    notify(listeners, file);
  }
  return entry.state;
}

/** Read a card's typed comment draft (`undefined` when untouched since load). */
export function getDeckDraft(file: string, key: string, cardId: string): string | undefined {
  const entry = entries.get(file);
  return entry && entry.key === key ? entry.drafts.get(cardId) : undefined;
}

/** Save a card's typed comment draft and notify only comment-control subscribers. */
export function setDeckDraft(
  file: string,
  key: string,
  cards: readonly CardWire[],
  cardId: string,
  text: string,
): void {
  if (!key) return;
  let entry = entries.get(file);
  if (!entry || entry.key !== key) {
    entry = { key, state: initialDeckState(key, cards), drafts: new Map() };
    entries.set(file, entry);
  }
  if (entry.drafts.get(cardId) === text) return;
  entry.drafts.set(cardId, text);
  notify(draftListeners, file);
}

/** Clear a file's deck entry (optionally only if it still matches `key`). */
export function clearDeck(file: string, key?: string): void {
  const entry = entries.get(file);
  if (!entry) return;
  if (key !== undefined && entry.key !== key) return;
  entries.delete(file);
  notify(listeners, file);
  notify(draftListeners, file);
}
