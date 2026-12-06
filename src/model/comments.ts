// Notes a person pins on a design: on a layer or a region of a screen, in the window, while
// playing, in the card in chat, or on a shared review. Pure: the backend stores them and the
// window and agents read them through these helpers.
import type { Step } from "./routes.js";

/** A box in the screen's own pixels. */
export type NoteBox = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

/** Where a note was pinned: what the person saw then. */
export type NoteWhere = {
  readonly screen: string;
  readonly state?: string;
  readonly mode: string;
  /** The width the screen was drawn at, when it isn't its own. */
  readonly width?: number;
  /** Data samples shown, by set ("plants: many"). */
  readonly sample?: string;
  /** The path played to get there, the step itself last (pinned while playing). */
  readonly step?: readonly Step[];
  /** The file's revision then. */
  readonly version: number;
  /** Where it was pinned from. */
  readonly from: "board" | "play" | "card" | "review";
};

export type NoteBy = { readonly kind: "person" | "agent"; readonly name: string };

export type NoteReply = {
  readonly words: string;
  readonly by: NoteBy;
  readonly at: number;
  /** An agent named its waiting proposal as the fix. */
  readonly fix?: true;
};

export type Note = {
  /** Its number in the file: the pin's label, and what agents name it by. */
  readonly n: number;
  readonly words: string;
  readonly by: NoteBy;
  readonly at: number;
  readonly where: NoteWhere;
  /** The layer it points at, when pinned on one (the box is where that layer was). */
  readonly layer?: string;
  readonly box: NoteBox;
  /** A still of what it pointed at (asset ID of a PNG), made just after pinning. */
  readonly crop?: string;
  readonly replies: readonly NoteReply[];
  readonly resolved?: { readonly by: NoteBy; readonly at: number; readonly kept?: true };
  /** The proposal an agent named as the fix: keeping it resolves the note. */
  readonly fix?: string;
};

export const MAX_WORDS = 2000;
export const MAX_REPLIES = 100;
/** A drag shorter than this is a click on a layer, not a region. */
export const MIN_REGION = 8;
/** Room kept round what a note points at in its crop. */
export const CROP_MARGIN = 24;

export type NewNote = Omit<Note, "n" | "replies" | "resolved" | "fix" | "crop">;

/** Words as a note keeps them: trimmed, control characters gone, at most MAX_WORDS. */
export function cleanWords(text: string): string {
  const kept = Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return (code < 32 && ch !== "\n") || code === 127 ? " " : ch;
  }).join("");
  return [...kept.replace(/\n{3,}/g, "\n\n").trim()].slice(0, MAX_WORDS).join("");
}

/** A box from two corners of a drag, in whole pixels, kept inside the screen. */
export function boxFrom(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
  size: { readonly w: number; readonly h: number },
): NoteBox {
  const clamp = (v: number, most: number) => Math.min(Math.max(v, 0), most);
  const x0 = Math.round(clamp(Math.min(a.x, b.x), size.w));
  const y0 = Math.round(clamp(Math.min(a.y, b.y), size.h));
  const x1 = Math.round(clamp(Math.max(a.x, b.x), size.w));
  const y1 = Math.round(clamp(Math.max(a.y, b.y), size.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Whether a drag is long enough to be a region. */
export const isRegion = (box: NoteBox) => box.w >= MIN_REGION && box.h >= MIN_REGION;

/** The crop of a note: what it points at with room round it, inside the screen. */
export function cropOf(box: NoteBox, size: { readonly w: number; readonly h: number }): NoteBox {
  return boxFrom(
    { x: box.x - CROP_MARGIN, y: box.y - CROP_MARGIN },
    { x: box.x + box.w + CROP_MARGIN, y: box.y + box.h + CROP_MARGIN },
    size,
  );
}

/** A box from the outside world: finite, non-negative, whole pixels, or undefined. */
export function checkBox(value: unknown): NoteBox | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { x, y, w, h } = value as Record<string, unknown>;
  const all = [x, y, w, h];
  if (!all.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 20_000))
    return undefined;
  return {
    x: Math.round(x as number),
    y: Math.round(y as number),
    w: Math.round(w as number),
    h: Math.round(h as number),
  };
}

export const isOpen = (note: Note) => !note.resolved;

/** Open notes first, each group oldest first: a pin's number reads in order. */
export function ordered(notes: readonly Note[]): Note[] {
  return [...notes].sort(
    (a, b) => Number(Boolean(a.resolved)) - Number(Boolean(b.resolved)) || a.n - b.n,
  );
}

export type Filter = "open" | "resolved";

export const filtered = (notes: readonly Note[], filter: Filter) =>
  ordered(notes).filter((note) => (filter === "open" ? isOpen(note) : !isOpen(note)));

/** The notes pinned on a screen in a state: Default's notes show on Default only. */
export function notesAt(notes: readonly Note[], screen: string, state?: string): Note[] {
  const at = state && state !== "default" ? state : undefined;
  return ordered(notes).filter(
    (note) =>
      note.where.screen === screen &&
      (note.where.state && note.where.state !== "default" ? note.where.state : undefined) === at,
  );
}

/** The next note's number in a file. */
export const nextNumber = (notes: readonly Note[]) =>
  notes.reduce((most, note) => Math.max(most, note.n), 0) + 1;

export function withReply(note: Note, reply: NoteReply): Note {
  return { ...note, replies: [...note.replies, reply].slice(-MAX_REPLIES) };
}

export function resolvedBy(note: Note, by: NoteBy, at: number, kept?: boolean): Note {
  return { ...note, resolved: { by, at, ...(kept && { kept: true as const }) } };
}

export function reopened(note: Note): Note {
  const { resolved: _gone, ...rest } = note;
  return rest;
}

/** Keeping a proposal resolves every open note that named it as the fix. */
export function keptFix(notes: readonly Note[], proposal: string, by: NoteBy, at: number): Note[] {
  return notes
    .filter((note) => isOpen(note) && note.fix === proposal)
    .map((note) => resolvedBy(note, by, at, true));
}

/** Undoing a Keep reopens the notes it resolved: those that named the kept proposal as the fix. */
export function unkeptFix(notes: readonly Note[], proposal: string): Note[] {
  return notes
    .filter((note) => note.resolved?.kept && note.fix === proposal)
    .map((note) => reopened(note));
}

/** The data samples a screen in a state shows, in a few words ("plants: many"). */
export function sampleWords(
  screenPicks: Readonly<Record<string, string>> | undefined,
  statePicks: Readonly<Record<string, string>> | undefined,
): string | undefined {
  const picks = { ...screenPicks, ...statePicks };
  const words = Object.entries(picks).map(([set, sample]) => `${set}: ${sample}`);
  return words.length ? words.join(", ") : undefined;
}

/** A stored note read back: its shape checked, or undefined when it doesn't read as one. */
export function readNote(value: unknown): Note | undefined {
  if (!value || typeof value !== "object") return undefined;
  const note = value as Partial<Note>;
  const where = note.where as Partial<NoteWhere> | undefined;
  const fine =
    typeof note.n === "number" &&
    Number.isInteger(note.n) &&
    note.n >= 1 &&
    typeof note.words === "string" &&
    typeof note.at === "number" &&
    typeof note.by?.name === "string" &&
    typeof where?.screen === "string" &&
    typeof where.mode === "string" &&
    typeof where.version === "number" &&
    checkBox(note.box) !== undefined &&
    Array.isArray(note.replies);
  return fine ? (note as Note) : undefined;
}
