// Linked libraries through the store: reading the library's file at a saved Version (cutting
// one when its head isn't saved), and the window's link, update, unlink and copy actions.
// The library itself is pure (src/model/libraries.ts); this file only reads and commits.
import type { Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { isIcon } from "../model/icons.js";
import {
  applyLibraryLink,
  detachLibraryComponent,
  keepRemovedFromLibrary,
  type LibraryResult,
  type LinkSource,
  libraryUpdateDiff,
  snapshotLibrary,
  unlinkLibrary,
} from "../model/libraries.js";
import type { DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import { EditRejected, FileChanged, FileGone, type Library, VersionGone } from "../service.js";
import type { Author } from "../store.js";
import type { Core } from "./core.js";
import { decodeDoc, type Entry, encode, type InputOf, store } from "./shared.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;

/** A library read for linking, and the file whose head must become a saved Version once kept. */
export type Pinned = { readonly source: LinkSource; readonly cut?: Entry };

const PIN_NOTE = "Saved for linking";

/** The file `ref` names (ID or exact title), never `target` itself. */
function sourceFile(core: Core, target: Entry, ref: string): Entry | string {
  const direct = core.library.get(ref);
  const named = [...core.library.values()].filter(
    (entry) => entry.row.title.toLowerCase() === ref.trim().toLowerCase(),
  );
  const found = direct ?? (named.length === 1 ? named[0] : undefined);
  if (!found) return `from: there's no one design file ${ref}; list names the files.`;
  if (found.row.id === target.row.id) return "from: a file can't link itself.";
  return found;
}

/**
 * `from` at `version` (else its newest saved Version) as a library snapshot for `kit`. A file
 * never saved on purpose links at its head, which becomes its first saved Version: nothing is
 * written here, `finishPins` cuts it once the edit holding the link is kept. Work after the
 * newest saved Version is never linked unasked, so a library's drafts don't reach other files.
 */
export function pinLibrary(
  core: Core,
  target: Entry,
  link: { readonly id: string; readonly from: string; readonly version?: unknown },
): Pinned {
  const source = sourceFile(core, target, link.from);
  if (typeof source === "string") return { source: { refused: source } };
  const { db } = core;
  const meta = { file: source.row.id, title: source.row.title };
  const refused = (problem: string): Pinned => ({ source: { refused: problem } });
  const version = link.version ?? db.latestSaved().get(source.row.id);
  if (version !== undefined) {
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
      return refused("version: give a Version number, like 3.");
    const row = db.versionRow(source.row.id, version);
    const text = row && db.version(source.row.id, version);
    const doc = text ? decodeDoc(text) : undefined;
    if (!row || !doc)
      return refused(
        `version: ${source.row.title} has no Version ${version}; outline it with versions: true.`,
      );
    if (!row.saved)
      return refused(
        `version: Version ${version} of ${source.row.title} is an automatic one; link a Version saved on purpose (outline with versions: true marks them), or save one first.`,
      );
    return {
      source: snapshotLibrary(doc, { ...meta, rev: row.rev, note: row.note }, link.id),
    };
  }
  return {
    source: snapshotLibrary(source.doc, { ...meta, rev: source.row.rev, note: PIN_NOTE }, link.id),
    cut: source,
  };
}

/** Each library pinned at its head becomes a saved Version (its automatic one, if it has one, is marked). */
export const finishPins = (core: Core, pins: readonly Pinned[], by: Author | null) =>
  Effect.gen(function* () {
    for (const { cut } of pins) {
      if (!cut) continue;
      const entry = core.library.get(cut.row.id);
      if (!entry || entry.row.rev !== cut.row.rev) continue;
      const head = core.db.versionRow(entry.row.id, entry.row.rev);
      if (head) yield* store(() => core.db.markSaved(entry.row.id, entry.row.rev));
      else
        yield* core.cutVersion(entry, {
          by,
          note: PIN_NOTE,
          kind: by?.kind === "person" || by === null ? "person" : "agent",
          saved: true,
        });
      yield* core.announce(entry.row.id);
    }
  });

const rejected = (problem: string) => new EditRejected({ step: 1, problems: problem });

/** A changed design checked as any edit is, or the words that refuse it. */
const checked = (result: LibraryResult) =>
  Effect.gen(function* () {
    if (!result.ok) return yield* rejected(result.problem);
    const read = checkFile(result.doc, { icon: isIcon });
    if (!read.ok)
      return yield* rejected(read.problems.map((p) => `${p.at}: ${p.message}`).join(" "));
    return read.value;
  });

const YOU: Author = { kind: "person", name: "You" };

/** The window's library actions: each is the person's edit, on the revision they saw. */
export function libraryLinks(core: Core) {
  const { lane, library, commit, personVersion } = core;
  const fileOf = (file: string) =>
    Effect.gen(function* () {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      return entry;
    });
  const current = (file: string, base: number) =>
    Effect.gen(function* () {
      const entry = yield* fileOf(file);
      if (entry.row.rev !== base) return yield* new FileChanged({ rev: entry.row.rev });
      return entry;
    });
  const save = (entry: Entry, doc: DesignFile, note: string) =>
    Effect.gen(function* () {
      if (encode(doc) === encode(entry.doc)) return entry.row.rev;
      return yield* commit(entry, doc, {
        touched: true,
        ...(personVersion(entry) && { version: { by: YOU, note, kind: "person" as const } }),
      });
    });
  /** The library `id` links, at `version` (else its newest saved one). */
  const updated = (entry: Entry, id: string, version: number | undefined) =>
    Effect.gen(function* () {
      const linked = entry.doc.libraries?.[id];
      if (!linked) return yield* rejected(`${id} isn't a library this file links.`);
      const source = library.get(linked.file);
      if (!source) return yield* new FileGone();
      const rev = version ?? core.db.latestSaved().get(linked.file) ?? linked.rev;
      const pinned = pinLibrary(core, entry, { id, from: linked.file, version: rev });
      if ("refused" in pinned.source) return yield* new VersionGone();
      const next = applyLibraryLink(
        entry.doc,
        id,
        pinned.source.library,
        pinned.source.assets,
        pinned.source.modes,
      );
      if (!next.ok) return yield* rejected(next.problem);
      return { linked, library: pinned.source.library, next: next.doc };
    });

  return {
    linkLibrary: Effect.fn(function* ({ file, base, id, from, version }: LibraryIn<"linkLibrary">) {
      const entry = yield* current(file, base);
      const pinned = pinLibrary(core, entry, { id, from, version });
      if ("refused" in pinned.source) return yield* rejected(pinned.source.refused);
      const { library: linked, assets, modes } = pinned.source;
      const doc = yield* checked(applyLibraryLink(entry.doc, id, linked, assets, modes));
      yield* finishPins(core, [pinned], YOU);
      const rev = yield* save(entry, doc, `Linked ${linked.title}`);
      return { rev, version: linked.rev };
    }, lane.withPermit),

    previewLibraryUpdate: Effect.fn(function* ({
      file,
      id,
      version,
    }: LibraryIn<"previewLibraryUpdate">) {
      const entry = yield* fileOf(file);
      const { library: next, next: updatedDoc } = yield* updated(entry, id, version);
      const diff = libraryUpdateDiff(entry.doc, updatedDoc, id);
      return {
        rev: next.rev,
        ...(next.note && { note: next.note }),
        currentDoc: encode(entry.doc),
        updatedDoc: encode(updatedDoc),
        screens: diff.screens,
        broken: diff.broken,
        canKeepRemoved: diff.broken.length > 0,
      };
    }),

    pullLibraryUpdate: Effect.fn(function* ({
      file,
      base,
      id,
      version,
      keepRemoved,
    }: LibraryIn<"pullLibraryUpdate">) {
      const entry = yield* current(file, base);
      const { library: next, next: updatedDoc } = yield* updated(entry, id, version);
      const { broken } = libraryUpdateDiff(entry.doc, updatedDoc, id);
      if (broken.length && !keepRemoved)
        return yield* rejected(
          `Version ${next.rev} of ${next.title} drops what this file uses: ${broken.map((item) => item.id).join(", ")}. Keep them as this file's own, or change those screens first.`,
        );
      const kept = keepRemoved ? keepRemovedFromLibrary(entry.doc, updatedDoc, id) : updatedDoc;
      const doc = yield* checked({ ok: true, doc: kept });
      const rev = yield* save(entry, doc, `Updated ${next.title} to Version ${next.rev}`);
      return { rev, version: next.rev };
    }, lane.withPermit),

    unlinkLibrary: Effect.fn(function* ({ file, base, id, keep }: LibraryIn<"unlinkLibrary">) {
      const entry = yield* current(file, base);
      const title = entry.doc.libraries?.[id]?.title ?? id;
      const doc = yield* checked(unlinkLibrary(entry.doc, id, keep ?? "used"));
      return { rev: yield* save(entry, doc, `Unlinked ${title}`) };
    }, lane.withPermit),

    detachComponent: Effect.fn(function* ({
      file,
      base,
      component,
      as,
    }: LibraryIn<"detachComponent">) {
      const entry = yield* current(file, base);
      const result = detachLibraryComponent(entry.doc, component, as);
      if (!result.ok) return yield* rejected(result.problem);
      const doc = yield* checked({ ok: true, doc: result.doc.file });
      const name = doc.components?.[result.doc.id]?.name ?? result.doc.id;
      const rev = yield* save(entry, doc, `Copied ${name} into this file`);
      return { rev, component: result.doc.id };
    }, lane.withPermit),
  };
}
