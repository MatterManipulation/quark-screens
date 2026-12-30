import { QUARK_LIMITS } from "@matter/sdk";
import { Call, callLine, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { partsOf, patchOf } from "../model/parts.js";
import { type Design, FileChanged, FileGone, type Library, VersionGone } from "../service.js";
import type { Core } from "./core.js";
import {
  authorOf,
  decodeDoc,
  type Entry,
  encode,
  type InputOf,
  json,
  oneLine,
  store,
} from "./shared.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;
type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

/** Matter refuses an answer past a size, counted as JSON with a few bytes of its own around it. */
const answerRoom = QUARK_LIMITS.resultBytes - 1024;
const fits = (answer: unknown) => Buffer.byteLength(encode(answer)) <= answerRoom;

/** The window's Versions: list, read, restore and save one. */
export function libraryVersions(core: Core) {
  const { db, lane, library, sinceVersion, commit, cutVersion, lastAct, announce } = core;
  const { followed, versionRead } = core;
  /** The Version at `rev`, read as the one before it, or the file, but for what differs. */
  const versionAt = ({ row, doc: now }: Entry, rev: number) => {
    const text = db.version(row.id, rev);
    const doc = text && decodeDoc(text, versionRead.get(row.id)?.doc ?? now);
    if (!doc) return undefined;
    if (followed.get(row.id)?.size) versionRead.set(row.id, { rev, doc });
    return doc;
  };
  return {
    versions: Effect.fn(function* ({ file, offset }: LibraryIn<"versions">) {
      if (!library.has(file)) return yield* new FileGone();
      const rows = db.versions(file, 31, Math.max(0, offset));
      return {
        versions: rows.slice(0, 30).map(({ file: _f, saved, ...row }) => ({
          ...row,
          ...(saved && { saved: true as const }),
        })),
        more: rows.length > 30,
      };
    }),
    version: Effect.fn(function* ({ file, rev, over }: LibraryIn<"version">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const last = versionRead.get(file);
      const base = over === entry.row.rev ? entry.doc : over === last?.rev ? last?.doc : undefined;
      const doc = versionAt(entry, rev);
      if (!doc) return yield* new VersionGone();
      const answer = base ? { parts: patchOf(base, doc), over } : { parts: partsOf(doc) };
      return fits(answer) ? answer : json(doc);
    }),
    restore: Effect.fn(function* ({ file, rev, base }: LibraryIn<"restore">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      if (entry.row.rev !== base) return yield* new FileChanged({ rev: entry.row.rev });
      const doc = versionAt(entry, rev);
      if (!doc) return yield* new VersionGone();
      // A new revision on top: nothing in the history goes, and Undo names the restore.
      lastAct.set(file, { rev: entry.row.rev + 1, kind: "restore", by: "You", version: rev });
      const next = yield* commit(entry, doc, {
        touched: true,
        version: {
          by: { kind: "person", name: "You" },
          note: `Restored Version ${rev}`,
          kind: "restore",
        },
      }).pipe(Effect.tapError(() => Effect.sync(() => lastAct.delete(file))));
      return { rev: next };
    }, lane.withPermit),
    saveVersion: Effect.fn(function* ({ file, note }: LibraryIn<"saveVersion">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const clean = oneLine(note ?? "", 200);
      // Without a note, a Version already at this revision keeps its name, now saved on purpose.
      const latest = db.versions(file, 1, 0)[0];
      if (!clean && latest?.rev === entry.row.rev) {
        if (!latest.saved) yield* store(() => db.markSaved(file, entry.row.rev));
        yield* announce(file);
        return { rev: entry.row.rev };
      }
      yield* cutVersion(entry, {
        by: { kind: "person", name: "You" },
        note: clean || "Saved version",
        kind: "person",
        saved: true,
      });
      sinceVersion.delete(file);
      // Files that link this one as a library see the newer saved Version.
      yield* announce(file);
      return { rev: entry.row.rev };
    }, lane.withPermit),
  };
}

/** The agent's save_version: a Version, or a note on its waiting proposal. */
export function designVersions(core: Core) {
  const { lane, resolve, agentView, putProposal, cutVersion, announce } = core;
  return {
    saveVersion: Effect.fn(function* ({ file, note }: DesignIn<"saveVersion">) {
      const entry = yield* resolve(file);
      const author = authorOf((yield* Call).agent);
      const view = agentView(entry, author);
      const clean = oneLine(note, 200);
      if (view.proposal) {
        yield* putProposal(entry.row.id, { ...view.proposal, note: clean, at: Date.now() });
        return json({
          proposal: clean,
          note: "Your proposal now carries this note for the person.",
        });
      }
      yield* cutVersion(entry, { by: author, note: clean, kind: "agent", saved: true });
      yield* announce(entry.row.id);
      return json({ version: entry.row.rev });
    }, lane.withPermit),
  };
}

export const saveVersionDescribe =
  ({ library }: Core) =>
  ({ file, note }: DesignIn<"saveVersion">) => {
    const entry = library.get(file);
    return Effect.succeed(entry ? callLine`Save ${entry.row.title} as ${note}` : undefined);
  };
