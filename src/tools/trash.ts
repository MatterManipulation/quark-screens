// Deleted, safety copies and portable files for the window: Delete moves a file to Deleted,
// Restore brings it back, Delete for good asks in the window and takes a safety copy first.
// Nothing leaves Deleted on its own within TRASH_DAYS.
import type { Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { collectSteps } from "../archive/collect.js";
import { sourceInCopy } from "../archive/copy-source.js";
import { TRASH_DAYS } from "../archive/keep.js";
import { packCopies } from "../archive/pack-copies.js";
import { copyFolder, listCopies, pruneCopies } from "../archive/safety.js";
import { inTurns } from "../archive/steps.js";
import { allScreens } from "../model/edit.js";
import { optionNames, type Proposal, proposalOf } from "../proposals.js";
import {
  CopyGone,
  DeleteMoved,
  FileGone,
  ImportRefused,
  type Library,
  StoreFailed,
} from "../service.js";
import { type Carry, kept, withArchiveExtension } from "./carry.js";
import type { Core } from "./core.js";
import { decodeDoc, type Entry, encode, type InputOf } from "./shared.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;

const DAY = 24 * 60 * 60 * 1000;

/** Whole days, rounded up, before a file deleted at `deleted` may go for good on its own. */
export const daysLeft = (deleted: number, now: number) =>
  Math.max(0, Math.ceil((deleted + TRASH_DAYS * DAY - now) / DAY));

/** What the delete card tells the person of a file; checked again, in the store's lane, before
 * it goes, so a yes deletes only the file as it was shown. Each waiting change carries its own
 * ID and revision, unseen on the card, so one edited meanwhile under the same name is a change
 * too; both lists are in a fixed order, so the same facts always compare equal. */
export function deleteFacts({ library, proposals }: Core, entry: Entry) {
  const id = entry.row.id;
  return {
    title: entry.row.title,
    rev: entry.row.rev,
    screens: allScreens(entry.doc).length,
    waiting: (proposals.get(id) ?? [])
      .map((item) => ({
        id: item.id,
        rev: item.rev,
        by: item.by.name,
        options: optionNames(item),
        note: item.note,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    linkedBy: [...library.values()]
      .filter((other) =>
        Object.values(other.doc.libraries ?? {}).some((linked) => linked.file === id),
      )
      .map((other) => other.row.title)
      .sort((a, b) => a.localeCompare(b)),
  };
}
export type DeleteFacts = ReturnType<typeof deleteFacts>;

export function libraryTrash(core: Core, carry: Carry) {
  const { dataDir, db, lane, library, proposals, announce } = core;

  const deletedRow = (file: string) =>
    Effect.gen(function* () {
      const row = yield* kept(() => db.row(file));
      if (!row || row.deleted === null) return yield* new FileGone();
      return row;
    });

  return {
    // An agent's delete passes what its card showed: anything else now deletes nothing.
    remove: Effect.fn(function* ({ file, shown }: LibraryIn<"remove"> & { shown?: DeleteFacts }) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      if (shown && encode(deleteFacts(core, entry)) !== encode(shown))
        return yield* new DeleteMoved({ title: shown.title });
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
      const made = yield* carry.bringIn(read.bundle, read.bundle.title);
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
      const collected = yield* inTurns(collectSteps(source), kept);
      // Its pictures are read as it is gathered: a copy past its days, removed meanwhile,
      // would come back without them.
      if (!(yield* kept(() => copyFolder(dataDir, copy)))) return yield* new CopyGone();
      if (!collected.ok) return yield* new ImportRefused({ reason: collected.reason });
      const made = yield* carry.bringIn(collected.bundle, source.title);
      return { id: made.id, title: made.title };
    }),
  };
}

/** Packs what is still text and gives the disk back. Cut short, each Version stays readable as it
 * is and the next check goes on; the rest of this one still runs. */
const packVersions = (core: Core) =>
  Effect.gen(function* () {
    yield* inTurns(core.db.packOld(), kept);
    yield* core.lane.withPermit(kept(core.db.shrink));
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`Screens left Versions to pack for its next check: ${failure.cause}`),
    ),
  );

/** The timer's work: old copies packed (the room that gives back may be what the next copy
 * needs), the store copied whole, as an older Screens opens it, before its last step (without
 * room for that copy the check ends there, nothing changed), old Versions packed, then files
 * deleted over TRASH_DAYS ago go for good after a copy that holds them (in the store's lane),
 * then a safety copy if anything changed since the last (outside it: SQLite's backup runs beside
 * writes), then what copies this check made packed. */
export const safetyCheck = (core: Core, carry: Carry) =>
  Effect.gen(function* () {
    yield* kept(() => pruneCopies(core.dataDir, Date.now()));
    yield* packCopies(core.dataDir);
    if (yield* kept(core.db.waiting))
      yield* carry.safetyCopy("update").pipe(
        // Another Screens took the step meanwhile, behind a copy of its own: that one is there.
        Effect.catchIf(
          () => !core.db.waiting(),
          () => Effect.void,
        ),
      );
    yield* packVersions(core);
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
    yield* packCopies(core.dataDir);
  });
