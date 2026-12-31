import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { Call, callLine, type Handlers, Person, State } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { handedOver, holdsWords, startScreen } from "../archive/words.js";
import { changes } from "../changes.js";
import { plainBytes } from "../export/still.js";
import { allScreens } from "../model/edit.js";
import { assetExtensions } from "../model/files.js";
import { isIcon } from "../model/icons.js";
import { withPatch } from "../model/parts.js";
import { blankFile, type StarterName } from "../model/starters.js";
import { stillOf } from "../model/still.js";
import { checkFile } from "../model/validate.js";
import {
  AssetRefused,
  type Design,
  EditRejected,
  FileChanged,
  FileGone,
  Library,
} from "../service.js";
import { fallbackFontFamily } from "../woff2.js";
import type { Carry } from "./carry.js";
import type { Core } from "./core.js";
import {
  authorOf,
  type Entry,
  encode,
  type InputOf,
  json,
  oneLine,
  readPicture,
  store,
} from "./shared.js";
import { daysLeft } from "./trash.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;
type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

/** What a list of files says when it goes on past `shown`. */
const moreFiles = (all: number, shown: number): Readonly<Record<string, string | number>> =>
  all > shown
    ? { more: `${all - shown} more; list again with cursor ${shown}.`, cursor: shown }
    : {};

/** The window's files: open, follow, save, rename, copy, archive, and pictures (Delete and
 * Deleted are in trash.ts). */
export function libraryFiles(core: Core) {
  const { db, lane, library, follow, aboutOf, openOf, announce, commit, personVersion, titled } =
    core;
  const freeTitle = (stem: string) => {
    for (let n = 1; ; n++) {
      const end = n === 1 ? "" : ` ${n}`;
      const title = `${oneLine(stem, 120 - end.length)}${end}`;
      if (!titled(title).length) return title;
    }
  };
  return {
    file: Effect.fn(function* ({ file }: LibraryIn<"file">) {
      const read = (entry: Entry | undefined) => (entry ? openOf(entry) : null);
      const state = yield* State.memory(Library.file, read(library.get(file)));
      return yield* follow(file, state, read);
    }),
    still: Effect.fn(function* ({ file, screen }: LibraryIn<"still">) {
      const read = (entry: Entry | undefined) => (entry ? stillOf(entry.doc, screen) : null);
      const state = yield* State.memory(Library.still, read(library.get(file)));
      return yield* follow(file, state, read);
    }),
    open: Effect.fn(function* ({ file }: LibraryIn<"open">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      return { ...aboutOf(entry), doc: encode(entry.doc) };
    }),
    save: Effect.fn(function* ({ file, base, patch, note }: LibraryIn<"save">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      if (entry.row.rev !== base) return yield* new FileChanged({ rev: entry.row.rev });
      const next = yield* Effect.try({
        try: () => withPatch(entry.doc, patch),
        catch: () =>
          new EditRejected({ step: 1, problems: "patch: Give each part of the design as JSON." }),
      });
      const checked = checkFile(next, { icon: isIcon });
      if (!checked.ok)
        return yield* new EditRejected({
          step: 1,
          problems: checked.problems.map((p) => `${p.at}: ${p.message}`).join(" "),
        });
      const changed = changes(entry.doc, checked.value);
      const rev = yield* commit(entry, checked.value, {
        touched: true,
        screens: changed.screens,
        ...(personVersion(entry) && {
          version: {
            by: { kind: "person", name: "You" },
            note: note ?? "Your edits",
            kind: "person",
          },
        }),
      });
      return { rev };
    }, lane.withPermit),
    rename: Effect.fn(function* ({ file, title }: LibraryIn<"rename">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const clean = oneLine(title, 120) || entry.row.title;
      yield* store(() => db.rename(file, clean));
      library.set(file, { ...entry, row: { ...entry.row, title: clean, updated: Date.now() } });
      yield* announce(file);
    }, lane.withPermit),
    // Duplicate in the window names the copy "<title> copy", or the next free "<title> copy 2",
    // so a title names one file; an agent's `file` may name it.
    copy: Effect.fn(function* ({ file, title: named }: LibraryIn<"copy"> & { title?: string }) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const id = randomUUID().slice(0, 8);
      const title =
        named === undefined ? freeTitle(`${entry.row.title} copy`) : oneLine(named, 120);
      yield* store(() =>
        db.create({
          id,
          title,
          doc: encode(entry.doc),
          by: null,
          touched: true,
          note: `Copied from ${entry.row.title}`,
        }),
      );
      const row = db.files().find((item) => item.id === id);
      if (row) library.set(id, { row, doc: entry.doc });
      yield* announce(id);
      return { id };
    }, lane.withPermit),
    archive: Effect.fn(function* ({ file, archived }: LibraryIn<"archive">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      yield* store(() => db.archive(file, archived));
      library.set(file, { ...entry, row: { ...entry.row, archived } });
      yield* announce(file);
    }, lane.withPermit),
    addAsset: Effect.fn(function* ({ name, data }: LibraryIn<"addAsset">) {
      const picture = readPicture(data);
      if ("refused" in picture) return yield* new AssetRefused({ reason: picture.refused });
      const { bytes, found, id } = picture;
      yield* store(() =>
        db.putAsset(id, found.type, found.w, found.h, bytes, assetExtensions[found.type]),
      );
      const family =
        found.type === "font/woff2" ? (found.family ?? fallbackFontFamily(name)) : undefined;
      return {
        id,
        type: found.type,
        w: found.w,
        h: found.h,
        bytes: bytes.length,
        ...(family && { family }),
        ...(found.style && { style: found.style }),
        ...(found.weight && { weight: found.weight }),
      };
    }),
  };
}

/** The agent's files: list them and create one, blank or as a copy of a `.screens` file. */
export function designFiles(core: Core, carry: Carry) {
  const { summaries, attach, library, agentView } = core;
  const createBlank = makeCreateBlank(core);

  /** Open a copy of a `.screens` file the agent named, once the person has seen what comes in. */
  const createFrom = (from: string, title: string) =>
    Effect.gen(function* () {
      // A file the agent named is read only once the person says yes; one they attached
      // through Matter is theirs already.
      const at = yield* carry.archiveAt(from);
      if (!handedOver(at.path, core.dataDir))
        yield* Person.confirm({
          title: `Open a copy of ${basename(at.path)}?`,
          rows: [
            { label: "File", value: at.path },
            { label: "Size", value: plainBytes(at.size) },
          ],
          confirmLabel: "Open",
        });
      const read = yield* carry.readArchive(at.path);
      const counts = read.manifest.counts;
      const made = yield* carry.bringIn(read.bundle, title);
      const start = startScreen(read.bundle.doc);
      if (authorOf((yield* Call).agent)) yield* attach(made.id, start);
      return json({
        file: made.id,
        title: made.title,
        rev: made.rev,
        ...(start && { screen: start }),
        holds: holdsWords(counts),
        next: "A new file, a whole copy. Outline it to work on it. The card is already shown.",
      });
    });
  return {
    list: Effect.fn(function* ({ query, deleted, cursor }: DesignIn<"list">) {
      const needle = query?.toLowerCase();
      const start = cursor ?? 0;
      if (deleted) {
        const now = Date.now();
        const gone = summaries().trash.filter(
          (file) => !needle || file.title.toLowerCase().includes(needle),
        );
        return {
          deleted: gone.slice(start, start + 50).map((file) => ({
            file: file.id,
            title: file.title,
            screens: file.screens,
            daysLeft: daysLeft(file.deleted, now),
          })),
          ...moreFiles(gone.length, start + 50),
        };
      }
      const all = summaries().files.filter(
        (file) => !file.archived && (!needle || file.title.toLowerCase().includes(needle)),
      );
      const author = authorOf((yield* Call).agent);
      // Counted as outline counts them: in the caller's own waiting change, if it has one.
      const screensOf = (id: string, accepted: number) => {
        const entry = library.get(id);
        const view = entry && agentView(entry, author);
        return view?.proposal ? allScreens(view.doc).length : accepted;
      };
      return {
        // `file`, the name every tool takes it by.
        files: all.slice(start, start + 50).map((file) => ({
          file: file.id,
          title: file.title,
          screens: screensOf(file.id, file.screens),
          updated: new Date(file.updated).toISOString().slice(0, 10),
          ...(file.proposal && { proposal: true }),
        })),
        ...moreFiles(all.length, start + 50),
      };
    }),
    create: Effect.fn(function* (input: DesignIn<"create">) {
      return yield* input.from === undefined
        ? createBlank(input)
        : createFrom(input.from, input.title);
    }),
  };
}

/** A new file from a starter token set, with one blank screen. */
function makeCreateBlank(core: Core) {
  const { db, lane, library, announce, attach } = core;
  return Effect.fn(function* ({ title, start, w, h }: DesignIn<"create">) {
    const starter: StarterName = start === undefined || start === "empty" ? "neutral" : start;
    const doc0 = blankFile(starter, w ?? 390, h ?? 844);
    const doc =
      start === "empty"
        ? {
            ...doc0,
            tokens: { modes: ["light"], set: {} },
            pages: doc0.pages.map((page) => ({
              ...page,
              screens: page.screens.map((screen) => ({
                ...screen,
                root: { ...screen.root, pad: 24, gap: 16, fill: "#ffffff" },
              })),
            })),
          }
        : doc0;
    const id = randomUUID().slice(0, 8);
    const author = authorOf((yield* Call).agent);
    const clean = oneLine(title, 120) || "Untitled";
    yield* store(() =>
      db.create({
        id,
        title: clean,
        doc: encode(doc),
        by: author,
        touched: author === null,
        note: "Created",
      }),
    );
    const row = db.files().find((item) => item.id === id);
    if (row) library.set(id, { row, doc });
    yield* announce(id);
    if (author) yield* attach(id, "screen-1");
    return {
      file: id,
      rev: 1,
      screen: "screen-1",
      modes: doc.tokens.modes,
      next: "screen-1 is a blank phone screen: build on it (a screen op with id screen-1 replaces it). Read kit ops, then edit. The card is already shown.",
    };
  }, lane.withPermit);
}

export const createDescribe = ({ title, from }: DesignIn<"create">) =>
  Effect.succeed(from ? callLine`Open a copy of ${from} as ${title}` : callLine`Create ${title}`);
