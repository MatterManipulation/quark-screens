// Words the person has begun and not sent, by what they are about: a changed card, a layer, a
// note replied to. They outlast the field they are typed in, which Back or a step away takes;
// sent or cancelled, they go. Nothing is stored: they last as long as the page.
import { useCallback, useSyncExternalStore } from "react";

const drafts = new Map<string, string>();
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The words begun at `key`: none until something is typed there, `""` once it is all erased. */
export const draftAt = (key: string): string | undefined => drafts.get(key);

/** Keeps the words at `key`; none lets them go. */
export function writeDraft(key: string, words: string | undefined): void {
  if (drafts.get(key) === words) return;
  if (words === undefined) drafts.delete(key);
  else drafts.set(key, words);
  changed();
}

/** Lets go of every draft whose key starts so. */
export function dropDrafts(start: string): void {
  const gone = [...drafts.keys()].filter((key) => key.startsWith(start));
  for (const key of gone) drafts.delete(key);
  if (gone.length > 0) changed();
}

/** The words begun at `key`, drawn anew as they change; nothing else redraws. */
export function useDraft(key: string): string | undefined {
  const now = useCallback(() => drafts.get(key), [key]);
  return useSyncExternalStore(subscribe, now, now);
}

/** The drafts on their way: one waits for a computer that is away longer than its field is there. */
const sending = new Set<string>();

/** Whether the words at `key` are on their way, and so aren't sent again. */
export function useSending(key: string): boolean {
  const now = useCallback(() => sending.has(key), [key]);
  return useSyncExternalStore(subscribe, now, now);
}

/** Sends the words at `key`, once: they go if it worked, unless changed since. Answers why not. */
export async function sendDraft(
  key: string,
  send: (words: string) => Promise<string | undefined>,
): Promise<string | undefined> {
  const words = drafts.get(key);
  if (!words?.trim() || sending.has(key)) return undefined;
  sending.add(key);
  changed();
  try {
    const failed = await send(words.trim());
    if (!failed && drafts.get(key) === words) drafts.delete(key);
    return failed;
  } finally {
    sending.delete(key);
    changed();
  }
}

/** The place of a comment on a proposal's card: the same through its revisions. */
export const cardDraft = (file: string, proposal: string, card: string): string =>
  `card/${file}/${proposal}/${card}`;

/** The place of a new note: the layer it is on, else any spot or region of its screen. */
export const noteDraft = (
  notes: string,
  at: { readonly screen: string; readonly state?: string; readonly layer?: string },
): string => `note/${notes}/${at.screen}/${at.state ?? ""}/${at.layer ?? ""}`;

/** The place of a reply: by when its note was made too, as a deleted note's number comes again. */
export const replyDraft = (notes: string, note: { readonly n: number; readonly at: number }) =>
  `reply/${notes}/${note.n}/${note.at}`;
