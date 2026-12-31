// What an agent reads of the person's notes: counts first, open notes first, one line of
// place each; one note in full on request. Inside the answer budget, with a cursor.
import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import { isOpen, type Note, type NoteBy, ordered } from "./model/comments.js";
import { shownTree } from "./model/data.js";
import { screenById } from "./model/edit.js";
import type { Step } from "./model/routes.js";
import type { DesignFile } from "./model/types.js";

/** Words kept per note in a list; `note` reads one whole. */
const LIST_WORDS = 280;
const PATH_STEPS = 6;

const short = (text: string, most: number) =>
  [...text].length > most ? `${[...text].slice(0, most - 1).join("")}…` : text;

const who = (by: NoteBy) => (by.kind === "person" ? "person" : by.name);
const when = (at: number) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

function stepName(doc: DesignFile, step: Step): string {
  const screen = screenById(doc, step.screen);
  const state =
    step.state && step.state !== "default"
      ? (screen?.states?.find((item) => item.id === step.state)?.name ?? step.state)
      : undefined;
  return [screen?.name ?? step.screen, state].filter(Boolean).join(" › ");
}

/** Where a note was pinned, in one line: screen › state · mode · width · sample · played path. */
export function whereLine(doc: DesignFile, note: Note): string {
  const { where } = note;
  const path = where.step ?? [];
  const names = path.slice(-PATH_STEPS).map((step) => stepName(doc, step));
  const steps = path.length > PATH_STEPS ? ["…", ...names] : names;
  const played = steps.length ? `played ${steps.join(" → ")}` : undefined;
  return [
    stepName(doc, { screen: where.screen, ...(where.state && { state: where.state }) }),
    where.mode,
    where.width && `${where.width} px`,
    where.sample,
    played,
  ]
    .filter(Boolean)
    .join(" · ");
}

const onLine = (note: Note) =>
  note.layer
    ? `layer ${note.layer}`
    : `region ${note.box.x},${note.box.y} ${note.box.w}×${note.box.h}`;

type Context = {
  readonly doc: DesignFile;
  /** The asking agent's own waiting proposal, if it has one. */
  readonly ownProposal?: string;
  /** Proposals still waiting in the file. */
  readonly waiting: ReadonlySet<string>;
  /** Brief clash summaries per waiting proposal ID against `doc`. */
  readonly clashes?: ReadonlyMap<string, readonly string[]>;
};

function fixLine(note: Note, ctx: Context): string | undefined {
  if (!note.fix || !isOpen(note)) return undefined;
  if (!ctx.waiting.has(note.fix)) return "the named fix was discarded";
  const base = note.fix === ctx.ownProposal ? "your waiting proposal" : "another agent's proposal";
  const clashes = ctx.clashes?.get(note.fix);
  return clashes?.length ? `${base} (clashes: ${clashes.join("; ")})` : base;
}

/** One note as a list row. */
function row(note: Note, ctx: Context) {
  const fix = fixLine(note, ctx);
  const last = note.replies.at(-1);
  return {
    note: note.n,
    words: short(note.words, LIST_WORDS),
    where: whereLine(ctx.doc, note),
    on: onLine(note),
    version: note.where.version,
    by: who(note.by),
    ...(note.resolved && { resolved: note.resolved.kept ? "kept the fix" : who(note.resolved.by) }),
    ...(note.replies.length && {
      replies: note.replies.length,
      last: `${who(last?.by ?? note.by)}: ${short(last?.words ?? "", 120)}`,
    }),
    ...(fix && { fix }),
  };
}

/** One note whole: every reply, and how to see its crop. */
export function noteAnswer(note: Note, ctx: Context) {
  const fix = fixLine(note, ctx);
  return {
    note: note.n,
    words: note.words,
    where: whereLine(ctx.doc, note),
    on: onLine(note),
    ...(note.layer && !layerHere(ctx.doc, note) && { gone: "that layer isn't there any more" }),
    version: note.where.version,
    by: who(note.by),
    at: when(note.at),
    ...(note.resolved && {
      resolved: note.resolved.kept ? "kept the fix" : `${who(note.resolved.by)}`,
    }),
    replies: note.replies.map((reply) => ({
      by: who(reply.by),
      words: reply.words,
      ...(reply.fix && { fix: true }),
    })),
    ...(fix && { fix }),
    ...(note.crop ? { picture: `picture: ${note.n} attaches its crop` } : {}),
  };
}

function layerHere(doc: DesignFile, note: Note): boolean {
  const screen = screenById(doc, note.where.screen);
  if (!screen || !note.layer) return false;
  const walk = (node: { id: string; children?: readonly unknown[] }): boolean =>
    node.id === note.layer ||
    (node.children ?? []).some((child) => walk(child as { id: string; children?: unknown[] }));
  // The noted state's own tree: a layer only Failed adds is there when the note is on Failed.
  return walk(shownTree(doc, screen, note.where.state));
}

export type Show = "open" | "resolved" | "all";

/** The list: counts, then the notes asked for, open first. */
export function feedbackAnswer(
  notes: readonly Note[],
  ctx: Context,
  show: Show = "open",
  cursor = 0,
) {
  const open = notes.filter(isOpen).length;
  const counts = { open, resolved: notes.length - open };
  const shown = ordered(notes).filter((note) =>
    show === "all" ? true : show === "open" ? isOpen(note) : !isOpen(note),
  );
  const ownClashes = ctx.ownProposal ? ctx.clashes?.get(ctx.ownProposal) : undefined;
  const clashHead = ownClashes?.length ? { clashes: ownClashes } : {};
  if (!shown.length)
    return {
      ...counts,
      ...clashHead,
      notes: [],
      note:
        show === "open" && notes.length
          ? "No open notes; show: resolved lists the rest."
          : "No notes yet.",
    };
  const rows = shown.map((note) => row(note, ctx));
  const page = fitting(
    rows,
    cursor,
    answerBudget - pageNote - sizeOf({ ...counts, ...clashHead }),
    sizeOf,
  );
  return {
    ...counts,
    ...clashHead,
    notes: page.taken,
    ...(page.next !== undefined && {
      more: `${rows.length - page.next} more notes; call again with cursor ${page.next}.`,
      cursor: page.next,
    }),
    act: "note: N reads one with every reply; reply, resolve or reopen act on it.",
  };
}
