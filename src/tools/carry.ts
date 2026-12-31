// A design file leaves and enters whole: a `.screens` archive out (Save a copy…, the agent's
// export) and in (Open a copy…, the agent's create from), safety copies before risky acts, and
// one way in for archives and safety copies alike.
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import * as Effect from "effect/Effect";
import quark from "../../quark.json" with { type: "json" };
import { collectSteps, type Source } from "../archive/collect.js";
import {
  ARCHIVE_EXTENSION,
  archiveLimits,
  assetIdPattern,
  type Bundle,
  sha256,
} from "../archive/format.js";
import { packSteps } from "../archive/pack.js";
import {
  type CopyInfo,
  type CopyReason,
  copyDbName,
  DAY,
  listCopies,
  pruneCopies,
  SAFETY_FOLDER,
  takeCopy,
} from "../archive/safety.js";
import { inTurns } from "../archive/steps.js";
import { tooLarge, unpackSteps } from "../archive/unpack.js";
import { AlreadyThere, writeFileAt } from "../archive/write-file.js";
import { assetId, sniff } from "../assets.js";
import { expandHome, stillRefusal } from "../export/write.js";
import { assetExtensions } from "../model/files.js";
import type { Asset } from "../model/types.js";
import { ExportFailed, ExportRefused, ImportRefused, StoreFailed } from "../service.js";
import type { ImportedAsset } from "../store.js";
import { beforeLastStep } from "../store-open.js";
import type { Core } from "./core.js";
import { type Entry, encode, oneLine } from "./shared.js";

const types: readonly Asset["type"][] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "font/woff2",
];
/** A store step with its answer typed; a failure is Screens' coded StoreFailed. */
export const kept = <A>(action: () => A) =>
  Effect.try({ try: action, catch: (cause) => new StoreFailed({ cause }) });
const failed = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** `path` ending in `.screens`, so the file opens as what it is. */
export const withArchiveExtension = (path: string) =>
  path.toLowerCase().endsWith(`.${ARCHIVE_EXTENSION}`) ? path : `${path}.${ARCHIVE_EXTENSION}`;

export function makeCarry(core: Core) {
  const { dataDir, db, lane, library, announce } = core;

  /** Whether an older Screens opens this copy in the store's place, and will for days yet. */
  const goesBack = (copy: CopyInfo) =>
    copy.reason === "update" &&
    Date.now() - copy.at < DAY &&
    beforeLastStep(join(dataDir, SAFETY_FOLDER, copy.name, copyDbName));

  /** A safety copy of the whole store. The timer and imports skip it when the newest copy
   * already holds the store as it is; before deleting for good a fresh copy is always made,
   * so the file outlives the copy it is in by SAFETY_DAYS. Before the store's last step only
   * one to go back with will do, and a copy finished after another Screens took it is none. */
  const safetyCopy = (reason: CopyReason, about?: string) =>
    Effect.gen(function* () {
      // Copies past their days go even when nothing changed since (the newest always stays).
      yield* kept(() => pruneCopies(dataDir, Date.now()));
      const fingerprint = yield* kept(() => db.fingerprint());
      const newest = yield* kept(() =>
        listCopies(dataDir).find((copy) => reason !== "update" || goesBack(copy)),
      );
      const fresh = reason === "delete" || reason === "cleanup";
      if (!fresh && newest?.fingerprint === fingerprint) return newest;
      const made = yield* Effect.tryPromise({
        try: () =>
          takeCopy(
            dataDir,
            reason,
            async (target) => {
              await db.backup(target);
              if (reason === "update" && !beforeLastStep(target))
                throw new Error("Another Screens changed the store before this copy was whole.");
            },
            { fingerprint, ...(about && { about }) },
          ),
        catch: (cause) => new StoreFailed({ cause }),
      });
      yield* kept(() => pruneCopies(dataDir, Date.now()));
      return made;
    });

  /** The live store's view of one file, for an archive. */
  const sourceOf = (entry: Entry): Source => ({
    title: entry.row.title,
    rev: entry.row.rev,
    touched: entry.row.touched,
    doc: entry.doc,
    versions: db.allVersions(entry.row.id),
    notes: db.notes(entry.row.id),
    asset: (id) => {
      const row = db.asset(id);
      const type = types.find((t) => t === row?.type);
      if (!type) return;
      try {
        const bytes = db.assetBytes(id);
        return bytes && { type, bytes };
      } catch {
        return;
      }
    },
  });

  /** Whether a design's duplicate fits one archive: its pictures, and the design twice (as it
   * is, and as the duplicate's one Version). */
  const aloneFits = (doc: Entry["doc"]) =>
    Object.keys(doc.assets ?? {}).reduce(
      (sum, id) => sum + (db.asset(id)?.bytes ?? 0),
      2 * Buffer.byteLength(encode(doc)),
    ) <= Math.min(archiveLimits.fileBytes, archiveLimits.unpackedBytes);

  /** The file whole as archive bytes, with what couldn't be carried (pictures lost before);
   * refused when it is more than Screens would open again. */
  const archiveOf = (entry: Entry) =>
    Effect.gen(function* () {
      const source = yield* kept(() => sourceOf(entry));
      const { versions, notes } = source;
      const refused = Effect.gen(function* () {
        const fits = yield* kept(() => aloneFits(entry.doc));
        return yield* new ExportRefused({
          reason:
            fits && (versions.length > 1 || notes.length)
              ? "This file's history is more than one .screens file can hold. Duplicate it and save the duplicate: it has the design as it is now, without the earlier Versions and the notes."
              : "This file is more than one .screens file can hold. Use fewer or smaller pictures, then save again.",
        });
      });
      // Known before the minutes it takes to gather and pack; the exact size, once packed.
      if (
        versions.reduce((sum, { doc }) => sum + doc.byteLength, 0) > archiveLimits.unpackedBytes ||
        versions.length > archiveLimits.versions ||
        notes.length > archiveLimits.notes
      )
        return yield* refused;
      const collected = yield* inTurns(collectSteps(source), kept);
      if (!collected.ok) return yield* new ExportFailed({ reason: collected.reason });
      const packed = yield* inTurns(packSteps(collected.bundle, quark.version, new Date()), kept);
      if (tooLarge(packed.bytes)) return yield* refused;
      return { ...packed, notCarried: collected.notCarried };
    });

  /** `replace`: the person approved replacing a file at exactly this path. Otherwise a file
   * there stays, and the save is refused saying so. */
  const writeArchive = (path: string, bytes: Uint8Array, replace: boolean) =>
    Effect.gen(function* () {
      const refused = yield* Effect.promise(() => stillRefusal(path));
      if (refused) return yield* new ExportRefused({ reason: refused });
      yield* Effect.tryPromise({
        try: () => writeFileAt(path, bytes, replace),
        catch: (cause) =>
          cause instanceof AlreadyThere
            ? new ExportRefused({
                reason: `${basename(path)} is already there. Save again and pick it to replace it, or give another name.`,
              })
            : new ExportFailed({ reason: failed(cause) }),
      });
    });

  /** A title no other file has: "Sprout", else "Sprout 2", "Sprout 3"… */
  const freeTitle = (wanted: string) => {
    const taken = new Set([...library.values()].map((entry) => entry.row.title.toLowerCase()));
    let title = wanted;
    for (let n = 2; taken.has(title.toLowerCase()); n++) title = `${wanted} ${n}`;
    return title;
  };

  /** The bundle's pictures, each checked (its kind, its ID the hash of its bytes, and the
   * same bytes as a picture already kept under that ID) before anything is written. */
  const checkPictures = (bundle: Bundle) =>
    Effect.gen(function* () {
      const checked: ImportedAsset[] = [];
      for (const [id, asset] of bundle.assets) {
        const found = sniff(asset.bytes);
        if (!assetIdPattern.test(id) || found?.type !== asset.type)
          return yield* new ImportRefused({ reason: "A picture in it isn't the kind it says." });
        if (found.clean && sha256(found.clean) !== sha256(asset.bytes))
          return yield* new ImportRefused({
            reason: "A picture in it isn't a safe canonical SVG.",
          });
        if (assetId(asset.bytes) !== id)
          return yield* new ImportRefused({ reason: "A picture in it doesn't match its name." });
        const there = yield* kept(() => (db.asset(id) ? db.assetBytes(id) : undefined)).pipe(
          Effect.orElseSucceed(() => undefined),
        );
        if (there && sha256(there) !== sha256(asset.bytes))
          return yield* new ImportRefused({
            reason: "A picture in it clashes with another picture here.",
          });
        checked.push({
          id,
          type: asset.type,
          w: found.w,
          h: found.h,
          bytes: asset.bytes,
          extension: assetExtensions[asset.type],
        });
      }
      return checked;
    });

  /** A checked bundle as a new file: never over another, its pictures keeping their IDs. Only
   * the writing takes the store's lane, and once begun it ends with the file in the library,
   * though whoever asked may have gone. */
  const bringIn = (bundle: Bundle, title: string) =>
    Effect.gen(function* () {
      const assets = yield* checkPictures(bundle);
      yield* safetyCopy("import", title);
      return yield* lane.withPermit(
        Effect.uninterruptible(
          Effect.gen(function* () {
            const id = randomUUID().slice(0, 8);
            const name = freeTitle(oneLine(title, 120) || "Untitled");
            // A later change makes the next revision, so it never lands on a carried Version.
            const rev = Math.max(bundle.rev, ...bundle.versions.map((version) => version.rev));
            if (rev > archiveLimits.rev)
              return yield* new ImportRefused({ reason: "Its revisions are out of range." });
            yield* kept(() =>
              db.importFile({
                id,
                title: name,
                rev,
                touched: bundle.touched,
                doc: encode(bundle.doc),
                versions: bundle.versions,
                notes: bundle.notes,
                assets,
              }),
            );
            const row = db.row(id);
            if (!row) return yield* new StoreFailed({ cause: "the new file didn't read back" });
            library.set(id, { row, doc: bundle.doc });
            yield* announce(id);
            return { id, title: name, rev };
          }),
        ),
      );
    });

  /** A `.screens` file read and checked whole: nothing is written unless all of it holds. */
  /** Where a `.screens` file is and how big, checked without reading it. */
  const archiveAt = (path: string) =>
    Effect.gen(function* () {
      const full = expandHome(path);
      if (!isAbsolute(full))
        return yield* new ImportRefused({ reason: "Give a full path to a .screens file." });
      const info = yield* Effect.promise(() => stat(full).catch(() => undefined));
      if (!info?.isFile()) return yield* new ImportRefused({ reason: `There's no file ${full}.` });
      if (info.size > archiveLimits.fileBytes)
        return yield* new ImportRefused({ reason: "This file is too large to open." });
      return { path: full, size: info.size };
    });

  /** A `.screens` file read and checked whole. */
  const readArchive = (path: string) =>
    Effect.gen(function* () {
      const { path: full } = yield* archiveAt(path);
      const bytes = yield* Effect.tryPromise({
        try: () => readFile(full),
        catch: () => new ImportRefused({ reason: `Screens couldn't read ${full}.` }),
      });
      const unpacked = yield* inTurns(unpackSteps(bytes), kept);
      if (!unpacked.ok) return yield* new ImportRefused({ reason: unpacked.reason });
      return { path: full, bytes: bytes.byteLength, ...unpacked };
    });

  return { safetyCopy, archiveOf, writeArchive, bringIn, archiveAt, readArchive, freeTitle };
}

export type Carry = ReturnType<typeof makeCarry>;
