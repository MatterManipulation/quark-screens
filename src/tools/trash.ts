// Deleted, safety copies and portable files for the window: Delete moves a file to Deleted,
// Restore brings it back, Delete for good asks in the window and takes a safety copy first.
// Nothing leaves Deleted on its own within TRASH_DAYS.
import type { Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { collectBundle } from "../archive/collect.js";
import { sourceInCopy } from "../archive/copy-source.js";
import { TRASH_DAYS } from "../archive/keep.js";
import { copyFolder, listCopies } from "../archive/safety.js";
import { type Proposal, proposalOf } from "../proposals.js";
import { CopyGone, FileGone, ImportRefused, type Library, StoreFailed } from "../service.js";
import { type Carry, kept, withArchiveExtension } from "./carry.js";
import type { Core } from "./core.js";
import { decodeDoc, type InputOf } from "./shared.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;

const DAY = 24 * 60 * 60 * 1000;

export function libraryTrash(core: Core, carry: Carry) {
  const { dataDir, db, lane, library, proposals, announce } = core;

  const deletedRow = (file: string) =>
    Effect.gen(function* () {
      const row = yield* kept(() => db.row(file));
      if (!row || row.deleted === null) return yield* new FileGone();
      return row;
    });

  return {
    remove: Effect.fn(function* ({ file }: LibraryIn<"remove">) {
      if (!library.has(file)) return yield* new FileGone();
      yield* kept(() => db.setDeleted(file, Date.now()));
      library.delete(file);
      proposals.delete(file);
      yield* announce(file);
    }, lane.withPermit),

    restoreFile: Effect.fn(function* ({ file }: LibraryIn<"restoreFile">) {
      const row = yield* deletedRow(file);
      const doc = decodeDoc(db.doc(file) ?? "");
      if (!doc) return yield* new FileGone();
      yield* kept(() => db.setDeleted(file, null));
      const { deleted: _gone, ...live } = row;
      library.set(file, { row: live, doc });
      const waiting = db.proposals(file).flatMap((item): Proposal[] => {
        const proposal = proposalOf(item, decodeDoc);
        return proposal ? [proposal] : [];
      });
      if (waiting.length) proposals.set(file, waiting);
      yield* announce(file);
    }, lane.withPermit),

    purge: Effect.fn(function* ({ file }: LibraryIn<"purge">) {
      const row = yield* deletedRow(file);
      const copy = yield* carry.safetyCopy("delete", row.title);
      // Only once a copy holds it does it go.
      if (!copy.files.some((item) => item.id === file))
        return yield* new StoreFailed({ cause: "the safety copy doesn't hold the file" });
      yield* kept(() => db.remove(file));
      yield* announce(file);
    }, lane.withPermit),

    exportFile: Effect.fn(function* ({ file, path }: LibraryIn<"exportFile">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const archive = yield* carry.archiveOf(entry);
      // Matter's save asked before replacing `path` itself; a name it gave without .screens
      // gains it here, and that file, unseen by the person, is never replaced.
      const target = withArchiveExtension(path);
      yield* carry.writeArchive(target, archive.bytes, target === path);
      return { path: target, bytes: archive.bytes.byteLength };
    }),

    // Reading and checking an archive or a copy needs no lane; only writing the new file does.
    importFile: Effect.fn(function* ({ path }: LibraryIn<"importFile">) {
      const read = yield* carry.readArchive(path);
      const made = yield* lane.withPermit(carry.bringIn(read.bundle, read.bundle.title));
      return { id: made.id, title: made.title };
    }),

    safetyCopies: Effect.fn(function* () {
      const copies = yield* kept(() => listCopies(dataDir));
      return {
        copies: copies.map((copy) => ({
          name: copy.name,
          at: copy.at,
          reason: copy.reason,
          ...(copy.about && { about: copy.about }),
          files: copy.files.map((item) => ({
            id: item.id,
            title: item.title,
            ...(item.deleted !== undefined && { deleted: item.deleted }),
          })),
        })),
      };
    }),

    restoreCopy: Effect.fn(function* ({ copy, file }: LibraryIn<"restoreCopy">) {
      const folder = yield* kept(() => copyFolder(dataDir, copy));
      if (!folder) return yield* new CopyGone();
      const source = yield* kept(() => sourceInCopy(folder, file, decodeDoc));
      if (typeof source === "string") return yield* new ImportRefused({ reason: source });
      const collected = collectBundle(source);
      if (!collected.ok) return yield* new ImportRefused({ reason: collected.reason });
      const made = yield* lane.withPermit(carry.bringIn(collected.bundle, source.title));
      return { id: made.id, title: made.title };
    }),
  };
}

/** The timer's work: files deleted over TRASH_DAYS ago go for good after a copy that holds
 * them (in the store's lane), then a safety copy if anything changed since the last (outside
 * it: SQLite's backup runs beside writes). */
export const safetyCheck = (core: Core, carry: Carry) =>
  Effect.gen(function* () {
    yield* core.lane.withPermit(
      Effect.gen(function* () {
        const now = Date.now();
        const expired = (yield* kept(() => core.db.trash())).filter(
          (row) => now - row.deleted > TRASH_DAYS * DAY,
        );
        if (!expired.length) return;
        const copy = yield* carry.safetyCopy("cleanup");
        for (const row of expired) {
          if (!copy.files.some((item) => item.id === row.id)) continue;
          yield* kept(() => core.db.remove(row.id));
          yield* core.announce(row.id);
        }
      }),
    );
    yield* carry.safetyCopy("timer");
  });
