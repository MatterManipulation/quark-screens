// Notes on a design, kept beside the file in SQLite: pinned by the person (window, Try it,
// the card in chat, a shared review), answered by agents through `feedback`. Each note gets
// a still of what it pointed at, drawn just after it is pinned, so it reads after the layer goes.
import { Call, Palette, Quark, State } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { views } from "../ui/views.js";
import { assetId, sniff } from "./assets.js";
import { feedbackAnswer, noteAnswer, type Show } from "./comments-answer.js";
import {
  checkBox,
  cleanWords,
  cropOf,
  isOpen,
  keptFix,
  type Note,
  type NoteBox,
  type NoteBy,
  type NoteWhere,
  nextNumber,
  readNote,
  reopened,
  resolvedBy,
  sampleWords,
  unkeptFix,
  withReply,
} from "./model/comments.js";
import { screenById } from "./model/edit.js";
import type { DesignFile, Node } from "./model/types.js";
import type { PictureJob } from "./pictures.js";
import {
  FileGone,
  NoteGone,
  NoteNotYours,
  Notes,
  type NotesLive,
  type PictureFailed,
  ScreenGone,
  StoreFailed,
  VersionGone,
} from "./service.js";
import type { Store } from "./store.js";

const PERSON: NoteBy = { kind: "person", name: "You" };
/** The layer a crop is cut to: a still, empty frame over the noted part. */
const MARKER = "__screens-note";
const CROP_SECONDS = 15;

type FileView = { readonly title: string; readonly rev: number; readonly doc: DesignFile };
type Draw = (
  job: PictureJob,
  seconds?: number,
) => Effect.Effect<{ readonly png: Uint8Array }, PictureFailed>;

export type NotesDeps = {
  readonly db: Store;
  /** The accepted file as it stands, or undefined when there is none by that ID. */
  readonly fileOf: (file: string) => FileView | undefined;
  /** A kept Version's design. */
  readonly versionOf: (file: string, rev: number) => DesignFile | undefined;
  /** Name the file as it stands as a Version, unless its revision is one already; its rev. */
  readonly pinVersion: (file: string) => Effect.Effect<number, StoreFailed>;
  readonly draw: Draw;
};

/** Plain JSON helpers, kept out of Effect bodies (the kit's lint). */
function readStored(texts: readonly string[]): Note[] {
  return texts.flatMap((text) => {
    try {
      const note = readNote(JSON.parse(text));
      return note ? [note] : [];
    } catch {
      return [];
    }
  });
}
const notesText = (notes: readonly Note[]) => JSON.stringify(notes);

/** The design with a still, empty frame over `box`, for a picture cut to it. */
export function withMarker(doc: DesignFile, screen: string, box: NoteBox): DesignFile {
  const marker: Node = {
    id: MARKER,
    type: "frame",
    left: box.x,
    top: box.y,
    w: box.w,
    h: box.h,
  } as Node;
  return {
    ...doc,
    pages: doc.pages.map((page) => ({
      ...page,
      screens: page.screens.map((item) =>
        item.id === screen
          ? { ...item, root: { ...item.root, children: [...(item.root.children ?? []), marker] } }
          : item,
      ),
    })),
  };
}

const store = (action: () => unknown) =>
  Effect.try({ try: action, catch: (cause) => new StoreFailed({ cause }) });

type PinInput = {
  readonly file: string;
  readonly words: string;
  readonly screen: string;
  readonly state?: string;
  readonly mode: string;
  readonly width?: number;
  readonly step?: readonly { readonly screen: string; readonly state?: string }[];
  readonly version: number;
  readonly from: NoteWhere["from"];
  readonly layer?: string;
  readonly box: NoteBox;
};

export type FeedbackInput = {
  readonly show?: Show;
  readonly note?: number;
  readonly picture?: number;
  readonly reply?: { readonly note: number; readonly text: string; readonly fix?: boolean };
  readonly resolve?: number | readonly number[];
  readonly reopen?: number;
  readonly cursor?: number;
};

export const makeNotes = (deps: NotesDeps) =>
  Effect.gen(function* () {
    const { db } = deps;
    const cache = new Map<string, readonly Note[]>();
    const held = new Map<string, Set<{ set: (value: NotesLive) => Effect.Effect<void> }>>();

    const notesOf = (file: string): readonly Note[] => {
      const cached = cache.get(file);
      if (cached) return cached;
      const loaded = readStored(db.notes(file));
      cache.set(file, loaded);
      return loaded;
    };
    const liveOf = (file: string) => ({
      notes: notesText(notesOf(file)),
      review: db.review(file) ?? null,
    });
    const announce = (file: string) =>
      Effect.gen(function* () {
        for (const state of held.get(file) ?? []) yield* state.set(liveOf(file));
      });
    /** Write the changed notes and show them everywhere. */
    const save = (file: string, changed: readonly Note[]) =>
      Effect.gen(function* () {
        if (!changed.length) return;
        yield* store(() => db.putNotes(file, changed));
        const byN = new Map(changed.map((note) => [note.n, note]));
        const before = notesOf(file);
        const kept = before.map((note) => byN.get(note.n) ?? note);
        const added = changed.filter((note) => !before.some((old) => old.n === note.n));
        cache.set(file, [...kept, ...added]);
        yield* announce(file);
      });
    const noteIn = (file: string, n: number) =>
      Effect.gen(function* () {
        const found = notesOf(file).find((note) => note.n === n);
        return found ?? (yield* new NoteGone({ note: n }));
      });

    /** Shared reviews, found by name in Matter's search on any paired device. */
    const publishReviews = Effect.gen(function* () {
      const entries = db.reviews().flatMap((review) => {
        const file = deps.fileOf(review.file);
        return file
          ? [
              {
                id: `review:${review.file}`,
                title: `Review ${file.title}`.slice(0, 120),
                kind: "Review",
                detail: `Version ${review.rev}`,
                target: Palette.open(views.review, { at: review.file }),
              },
            ]
          : [];
      });
      yield* Palette.publish(entries.slice(0, 500));
    }).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`Screens couldn't list its reviews in search: ${String(failure)}`),
      ),
    );

    /** The still of what a note points at, kept as a picture once drawn. */
    const crop = (file: string, note: Note, doc: DesignFile) =>
      Effect.gen(function* () {
        const screen = screenById(doc, note.where.screen);
        if (!screen) return;
        const size = { w: note.where.width ?? screen.w, h: screen.h === "hug" ? 20_000 : screen.h };
        const drawn = yield* deps.draw(
          {
            file: withMarker(doc, screen.id, cropOf(note.box, size)),
            cases: [
              {
                screen: screen.id,
                ...(note.where.state && { state: note.where.state }),
                mode: note.where.mode,
                ...(note.where.width && { width: note.where.width }),
              },
            ],
            layer: MARKER,
            format: "png",
            assets: db.assetsDir,
          },
          CROP_SECONDS,
        );
        const found = sniff(drawn.png);
        if (!found) return;
        const id = assetId(drawn.png);
        yield* store(() => db.putAsset(id, found.type, found.w, found.h, drawn.png, "png"));
        // A note deleted meanwhile may have handed its number to a new one.
        const now = notesOf(file).find((item) => item.n === note.n && item.at === note.at);
        if (now) yield* save(file, [{ ...now, crop: id }]);
      }).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`Screens couldn't draw note ${note.n}'s picture: ${String(failure)}`),
        ),
      );

    const live = Effect.fn(function* ({ file }: { file: string }) {
      const state = yield* State.memory(Notes.file, liveOf(file));
      const set = held.get(file) ?? new Set();
      set.add(state);
      held.set(file, set);
      yield* Effect.addFinalizer(() => Effect.sync(() => set.delete(state)));
      return { state };
    });

    const pin = Effect.fn(function* (input: PinInput) {
      const file = deps.fileOf(input.file);
      if (!file) return yield* new FileGone();
      const doc =
        input.version === file.rev
          ? file.doc
          : (deps.versionOf(input.file, input.version) ?? file.doc);
      const screen = screenById(doc, input.screen) ?? screenById(file.doc, input.screen);
      if (!screen) return yield* new ScreenGone({ screen: input.screen });
      const state =
        input.state && input.state !== "default"
          ? screen.states?.find((item) => item.id === input.state)
          : undefined;
      const sample = sampleWords(screen.data, state?.data);
      const note: Note = {
        n: nextNumber(notesOf(input.file)),
        words: cleanWords(input.words) || "…",
        by: PERSON,
        at: Date.now(),
        where: {
          screen: screen.id,
          ...(state && { state: state.id }),
          mode: input.mode,
          ...(input.width && input.width !== screen.w && { width: input.width }),
          ...(sample && { sample }),
          ...(input.step?.length && { step: input.step }),
          version: input.version,
          from: input.from,
        },
        ...(input.layer && { layer: input.layer }),
        box: checkBox(input.box) ?? { x: 0, y: 0, w: 0, h: 0 },
        replies: [],
      };
      yield* save(input.file, [note]);
      yield* Quark.background(crop(input.file, note, doc));
      return { n: note.n };
    });

    const reply = Effect.fn(function* (input: { file: string; note: number; words: string }) {
      if (!deps.fileOf(input.file)) return yield* new FileGone();
      const note = yield* noteIn(input.file, input.note);
      const words = cleanWords(input.words);
      if (!words) return;
      yield* save(input.file, [withReply(note, { words, by: PERSON, at: Date.now() })]);
    });

    const resolve = Effect.fn(function* (input: { file: string; note: number; resolved: boolean }) {
      if (!deps.fileOf(input.file)) return yield* new FileGone();
      const note = yield* noteIn(input.file, input.note);
      if (Boolean(note.resolved) === input.resolved) return;
      yield* save(input.file, [
        input.resolved ? resolvedBy(note, PERSON, Date.now()) : reopened(note),
      ]);
    });

    const remove = Effect.fn(function* (input: { file: string; note: number }) {
      if (!deps.fileOf(input.file)) return yield* new FileGone();
      const note = yield* noteIn(input.file, input.note);
      if (note.by.kind !== "person") return yield* new NoteNotYours();
      yield* store(() => db.dropNote(input.file, input.note));
      cache.set(
        input.file,
        notesOf(input.file).filter((item) => item.n !== input.note),
      );
      yield* announce(input.file);
    });

    const share = Effect.fn(function* (input: { file: string; rev?: number }) {
      const file = deps.fileOf(input.file);
      if (!file) return yield* new FileGone();
      // A saved Version is pinned as it is (Show the newest); else the file as it stands.
      const pinned = input.rev !== undefined && input.rev !== file.rev ? input.rev : undefined;
      if (pinned !== undefined && !deps.versionOf(input.file, pinned))
        return yield* new VersionGone();
      const rev = pinned ?? (yield* deps.pinVersion(input.file));
      yield* store(() => db.putReview(input.file, rev, Date.now()));
      yield* announce(input.file);
      yield* publishReviews;
      return { rev };
    });

    const unshare = Effect.fn(function* (input: { file: string }) {
      if (!deps.fileOf(input.file)) return yield* new FileGone();
      yield* store(() => db.dropReview(input.file));
      yield* announce(input.file);
      yield* publishReviews;
    });

    /** Keeping a proposal resolves the notes an agent said it fixes. */
    const kept = (file: string, proposal: string) =>
      save(file, keptFix(notesOf(file), proposal, PERSON, Date.now())).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `Screens kept the change but couldn't resolve its notes: ${String(failure)}`,
          ),
        ),
      );

    /** Undo of a Keep reopens the notes it resolved; Redo resolves them again. */
    const keptAgain = Effect.fn(function* (input: {
      file: string;
      proposal: string;
      kept: boolean;
    }) {
      if (!deps.fileOf(input.file)) return yield* new FileGone();
      const notes = notesOf(input.file);
      yield* save(
        input.file,
        input.kept
          ? keptFix(notes, input.proposal, PERSON, Date.now())
          : unkeptFix(notes, input.proposal),
      );
    });

    /** The agent's feedback tool: act on one note if asked, then answer. */
    const feedback = Effect.fn(function* (
      file: string,
      input: FeedbackInput,
      agent: {
        readonly name: string;
        readonly proposal?: string;
        readonly waiting: ReadonlySet<string>;
        readonly clashes?: ReadonlyMap<string, readonly string[]>;
      },
    ) {
      const view = deps.fileOf(file);
      if (!view) return yield* new FileGone();
      const ctx = {
        doc: view.doc,
        ownProposal: agent.proposal,
        waiting: agent.waiting,
        ...(agent.clashes && { clashes: agent.clashes }),
      };
      const by: NoteBy = { kind: "agent", name: agent.name };
      const settled = [...new Set([input.resolve ?? []].flat())];
      // Every note named is looked up first, so an answer that fails has changed nothing.
      const named = [input.reply?.note, ...settled, input.reopen, input.picture, input.note];
      for (const n of named) if (n !== undefined) yield* noteIn(file, n);
      const done: string[] = [];
      let acted: number | undefined;
      if (input.reply) {
        const note = yield* noteIn(file, input.reply.note);
        const fix = input.reply.fix === true && agent.proposal !== undefined;
        const words = cleanWords(input.reply.text) || "…";
        const replied = withReply(note, { words, by, at: Date.now(), ...(fix && { fix: true }) });
        yield* save(file, [fix ? { ...replied, fix: agent.proposal } : replied]);
        done.push(
          fix
            ? `Replied to note ${note.n}; keeping your proposal resolves it.`
            : input.reply.fix
              ? `Replied to note ${note.n}. You have no waiting proposal to name as the fix; if your edit already applied directly, call feedback with resolve: ${note.n}.`
              : `Replied to note ${note.n}.`,
        );
        acted = note.n;
      }
      for (const [n, resolved] of [
        ...settled.map((one) => [one, true] as const),
        ...(input.reopen === undefined ? [] : [[input.reopen, false] as const]),
      ]) {
        const note = yield* noteIn(file, n);
        if (Boolean(note.resolved) !== resolved)
          yield* save(file, [resolved ? resolvedBy(note, by, Date.now()) : reopened(note)]);
        done.push(`${resolved ? "Resolved" : "Reopened"} note ${n}.`);
        acted = n;
      }
      if (input.picture !== undefined) {
        const note = yield* noteIn(file, input.picture);
        const bytes = note.crop ? db.assetBytes(note.crop) : undefined;
        if (bytes) yield* Call.attach({ image: bytes, mimeType: "image/png" });
        done.push(
          bytes
            ? `Attached note ${note.n}'s crop.`
            : `Note ${note.n} has no picture; look at ${note.where.screen} instead.`,
        );
        acted ??= note.n;
      }
      const one = input.note ?? (input.picture !== undefined ? acted : undefined);
      if (one === undefined && acted !== undefined) {
        const replied = input.reply?.fix ? yield* noteIn(file, input.reply.note) : undefined;
        const fix = replied && noteAnswer(replied, ctx).fix;
        const open = notesOf(file).filter(isOpen).length;
        return { done: done.join(" "), ...(fix && { fix }), open };
      }
      if (one !== undefined) {
        const note = yield* noteIn(file, one);
        return { ...(done.length && { done: done.join(" ") }), ...noteAnswer(note, ctx) };
      }
      return feedbackAnswer(notesOf(file), ctx, input.show, input.cursor);
    });

    yield* publishReviews;
    return { live, pin, reply, resolve, remove, share, unshare, kept, keptAgain, feedback };
  });
