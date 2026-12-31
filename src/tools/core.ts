import { Call, Gluons, Quark, State } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { makeNotes } from "../comments.js";
import { makeExports } from "../export/run.js";
import { allScreens, screenById } from "../model/edit.js";
import { isIcon } from "../model/icons.js";
import { partsOf } from "../model/parts.js";
import type { DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import { makePictures } from "../pictures.js";
import { optionFor, optionNames, type Proposal, proposalOf, rowOf, wireOf } from "../proposals.js";
import sampleFile from "../sample.json" with { type: "json" };
import {
  FileGone,
  Library,
  type OpenFile,
  OptionGone,
  StoreFailed,
  VersionGone,
} from "../service.js";
import { type Author, openStore, type VersionMeta, type VersionRow } from "../store.js";
import { mend, mendRows } from "./live.js";
import { decodeDoc, type Entry, encode, gluonId, sameAuthor, store } from "./shared.js";
import { makeChecked } from "./trusted.js";

/** What `follow` uses of a file's live state. */
type Following<A> = {
  readonly get: Effect.Effect<unknown>;
  readonly set: (value: A | null) => Effect.Effect<void>;
  readonly change: (change: (draft: object) => void) => Effect.Effect<void>;
};

/** What every tool shares: the store, the files and proposals held in memory, and the
 * helpers that change them. Built once as the quark starts. */
export const makeCore = Effect.gen(function* () {
  const { dataDir } = yield* Quark;
  const db = yield* Effect.acquireRelease(
    Effect.try({ try: () => openStore(dataDir), catch: (cause) => new StoreFailed({ cause }) }),
    (opened) => Effect.sync(() => opened.close()),
  );
  const lane = yield* Semaphore.make(1);
  const pictures = yield* makePictures;
  const exports = makeExports(db.assetsDir, pictures.draw);

  const library = new Map<string, Entry>();
  const proposals = new Map<string, Proposal[]>();
  const sinceVersion = new Map<string, Set<string>>();
  /** Recent revisions per file in memory (up to 25) so stale-base edits can 3-way merge even between 10-minute person checkpoints. */
  const recentDocs = new Map<string, Map<number, DesignFile>>();
  const rememberRev = (id: string, rev: number, doc: DesignFile) => {
    let map = recentDocs.get(id);
    if (!map) {
      map = new Map();
      recentDocs.set(id, map);
    }
    map.set(rev, doc);
    while (map.size > 25) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  };
  const docAtRev = (id: string, rev: number): DesignFile | undefined => {
    const cached = recentDocs.get(id)?.get(rev);
    if (cached) return cached;
    const saved = db.version(id, rev);
    return saved ? decodeDoc(saved) : undefined;
  };
  /** The revision a Keep or a restore made, per file, so the window's Undo can name it. */
  const lastAct = new Map<string, NonNullable<OpenFile["last"]>>();
  /** The last time an agent took back its waiting change, per file, for the window to say. */
  const tookBack = new Map<string, NonNullable<OpenFile["tookBack"]>>();
  const designs = makeChecked(dataDir);
  for (const row of db.files()) {
    const text = db.doc(row.id);
    const doc = text && designs.read(text);
    if (doc) {
      library.set(row.id, { row, doc });
      rememberRev(row.id, row.rev, doc);
    } else
      yield* Effect.logWarning(`Screens skipped file ${row.id}: it no longer reads as a design.`);
  }
  for (const entry of library.values()) {
    const list: Proposal[] = [];
    for (const row of db.proposals(entry.row.id)) {
      const proposal = proposalOf(row, designs.read);
      if (proposal) list.push(proposal);
      else yield* Effect.logWarning(`Screens dropped an unreadable proposal on ${entry.row.id}.`);
    }
    if (list.length) proposals.set(entry.row.id, list);
  }
  yield* Effect.addFinalizer(() =>
    Effect.try(() => {
      const waiting = [...proposals.values()].flat();
      designs.close([
        ...[...library.values()].map((entry) => entry.doc),
        ...waiting.flatMap((item) => [item.baseDoc, ...item.options.map(({ doc }) => doc)]),
      ]);
    }).pipe(
      Effect.catch(({ cause }) =>
        Effect.logWarning(`Screens will check its designs again at its next start: ${cause}`),
      ),
    ),
  );
  // The sample comes only into an empty store: files in Deleted count, so deleting every
  // file never brings it back.
  if (library.size === 0 && db.trash().length === 0) {
    const checked = checkFile(sampleFile, { icon: isIcon });
    if (checked.ok) {
      const id = "sample";
      db.create({
        id,
        title: "Sprout",
        doc: encode(checked.value),
        by: null,
        touched: false,
        note: "Sample",
      });
      const row = db.files().find((item) => item.id === id);
      if (row) {
        library.set(id, { row, doc: checked.value });
        rememberRev(id, row.rev, checked.value);
      }
    } else
      yield* Effect.logWarning(`The bundled sample doesn't read: ${checked.problems[0]?.message}`);
  }

  // A deleted file's screen count, read once: Deleted lists it without its design in memory.
  const trashCounts = new Map<string, number>();
  const trashScreens = (id: string) => {
    const known = trashCounts.get(id);
    if (known !== undefined) return known;
    const doc = designs.read(db.doc(id) ?? "");
    const count = doc ? allScreens(doc).length : 0;
    trashCounts.set(id, count);
    return count;
  };
  const summaries = () => {
    const saved = db.latestSaved();
    return {
      files: [...library.values()]
        .sort((a, b) => b.row.updated - a.row.updated)
        .map(({ row, doc }) => ({
          id: row.id,
          title: row.title,
          updated: row.updated,
          screens: allScreens(doc).length,
          pages: doc.pages.length,
          components: Object.keys(doc.components ?? {}).length,
          tokens: Object.keys(doc.tokens.set).length,
          ...(saved.has(row.id) && { latestSavedRev: saved.get(row.id) }),
          rev: row.rev,
          ...(row.archived && { archived: true as const }),
          ...(proposals.get(row.id)?.length && { proposal: true as const }),
        })),
      assets: db.assetsDir,
      trash: db.trash().map((row) => ({
        id: row.id,
        title: row.title,
        deleted: row.deleted,
        screens: trashScreens(row.id),
      })),
    };
  };
  const files = yield* State.memory(Library.files, summaries());
  /** What brings each live state of a file up to date with it. */
  const followed = new Map<string, Set<(entry: Entry | undefined) => Effect.Effect<void>>>();
  /** The saved Version read last of each file a window or a card follows: the next is mostly the same. */
  const versionRead = new Map<string, { readonly rev: number; readonly doc: DesignFile }>();
  /** Keeps `state` at what `read` makes of the file, or of its being gone, while it is followed. */
  const follow = <A extends object, S extends Following<A>>(
    file: string,
    state: S,
    read: (entry: Entry | undefined) => A | null,
  ) => {
    const update = (entry: Entry | undefined) =>
      Effect.gen(function* () {
        const next = read(entry);
        if (next && (yield* state.get)) yield* state.change((draft) => mend(draft, next));
        else yield* state.set(next);
      });
    const updates = followed.get(file) ?? new Set();
    updates.add(update);
    followed.set(file, updates);
    const stop = Effect.addFinalizer(() =>
      Effect.sync(() => {
        updates.delete(update);
        if (updates.size) return;
        followed.delete(file);
        versionRead.delete(file);
      }),
    );
    return Effect.as(stop, { state });
  };

  const aboutOf = (entry: Entry): Omit<OpenFile, "doc"> => ({
    id: entry.row.id,
    title: entry.row.title,
    rev: entry.row.rev,
    touched: entry.row.touched,
    proposals: (proposals.get(entry.row.id) ?? []).map((item) => wireOf(item, entry.doc)),
    ...(lastAct.get(entry.row.id)?.rev === entry.row.rev && { last: lastAct.get(entry.row.id) }),
    ...(tookBack.has(entry.row.id) && { tookBack: tookBack.get(entry.row.id) }),
  });
  const openOf = (entry: Entry): OpenFile => ({ ...aboutOf(entry), doc: partsOf(entry.doc) });
  const announce = (id: string) =>
    Effect.gen(function* () {
      const entry = library.get(id);
      if (entry) rememberRev(id, entry.row.rev, entry.doc);
      else {
        recentDocs.delete(id);
        versionRead.delete(id);
      }
      const listed = summaries();
      yield* files.change((draft) => {
        mendRows(draft.files, listed.files);
        mendRows(draft.trash, listed.trash);
      });
      for (const update of followed.get(id) ?? []) yield* update(entry);
      yield* Gluons.changed("design");
    });

  /** How a tool's `file` meets a title: whole, ignoring case and the ends' spaces. */
  const sameTitle = (title: string, ref: string) =>
    title.toLowerCase() === ref.trim().toLowerCase();
  /** Live files named `ref`: more than one means no tool can name either by title. */
  const titled = (ref: string) =>
    [...library.values()].filter((entry) => sameTitle(entry.row.title, ref));
  /** A file in Deleted by ID or title; `shared` when several there have that title. */
  const inDeleted = (
    ref: string,
  ):
    | { readonly row: ReturnType<typeof db.trash>[number] }
    | { readonly shared: number }
    | undefined => {
    const rows = db.trash();
    const direct = rows.find((row) => row.id === ref);
    if (direct) return { row: direct };
    const named = rows.filter((row) => sameTitle(row.title, ref));
    const [first] = named;
    if (named.length > 1) return { shared: named.length };
    return first ? { row: first } : undefined;
  };

  const resolve = (ref: string) =>
    Effect.gen(function* () {
      const direct = library.get(ref);
      if (direct) return direct;
      const named = titled(ref);
      if (named.length === 1 && named[0]) return named[0];
      const deleted = named.length ? undefined : inDeleted(ref);
      return yield* new FileGone(deleted && "row" in deleted ? { deleted: deleted.row.title } : {});
    });

  /** A file's accepted design, or one of its saved Versions, for export. */
  const designAt = (entry: Entry, rev: number | undefined) =>
    Effect.gen(function* () {
      if (rev === undefined || rev === entry.row.rev)
        return { doc: entry.doc, version: entry.row.rev };
      const text = db.version(entry.row.id, rev);
      const doc = text && decodeDoc(text);
      if (!doc) return yield* new VersionGone();
      return { doc, version: rev };
    });

  /** The document an agent works on: its own open proposal (the option named, else the
   * first), or the accepted design. */
  const ownProposal = (entry: Entry, author: Author | null) =>
    author
      ? proposals.get(entry.row.id)?.find((proposal) => sameAuthor(proposal.by, author))
      : undefined;
  const agentView = (entry: Entry, author: Author | null) => {
    const own = ownProposal(entry, author);
    return { doc: own?.options[0]?.doc ?? entry.doc, proposal: own };
  };
  /** As agentView, at the option the agent names. */
  const optionView = (entry: Entry, author: Author | null, option: string | undefined) =>
    Effect.gen(function* () {
      const own = ownProposal(entry, author);
      const found = optionFor(own, option);
      if (found.gone)
        return yield* new OptionGone({ option: option ?? "", options: optionNames(own) });
      return { doc: found.option?.doc ?? entry.doc, proposal: own };
    });
  const putProposal = (file: string, proposal: Proposal) =>
    Effect.gen(function* () {
      yield* store(() => db.putProposal(rowOf(file, proposal)));
      proposals.set(file, [
        ...(proposals.get(file) ?? []).filter((item) => item.id !== proposal.id),
        proposal,
      ]);
    }).pipe(Effect.ensuring(announce(file)));
  const dropProposal = (file: string, proposal: string) =>
    Effect.gen(function* () {
      yield* store(() => db.dropProposal(file, proposal));
      proposals.set(
        file,
        (proposals.get(file) ?? []).filter((item) => item.id !== proposal),
      );
    }).pipe(Effect.ensuring(announce(file)));

  const checkpoint = (entry: Entry, note: string) => {
    const latest = db.versions(entry.row.id, 1, 0)[0];
    if (latest && latest.rev >= entry.row.rev) return;
    const names = [...(sinceVersion.get(entry.row.id) ?? [])];
    db.write(entry.row.id, entry.row.rev, encode(entry.doc), entry.row.touched, {
      by: { kind: "person", name: "You" },
      note: names.length
        ? `Edited ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`
        : note,
      kind: "person",
    });
    sinceVersion.delete(entry.row.id);
  };

  const commit = (
    entry: Entry,
    doc: DesignFile,
    options: {
      touched: boolean;
      version?: { by: Author | null; note: string; kind: VersionRow["kind"] };
      screens?: readonly string[];
      /** The proposal this settles is put or dropped next, which tells the windows of both. */
      quiet?: true;
    },
  ) =>
    Effect.gen(function* () {
      const rev = entry.row.rev + 1;
      const touched = entry.row.touched || options.touched;
      if (options.version && options.version.kind !== "person")
        checkpoint(entry, "Before this change");
      yield* store(() => db.write(entry.row.id, rev, encode(doc), touched, options.version));
      const row = { ...entry.row, rev, touched, updated: Date.now() };
      library.set(entry.row.id, { row, doc });
      if (!options.version && options.screens) {
        const set = sinceVersion.get(entry.row.id) ?? new Set<string>();
        for (const id of options.screens) set.add(screenById(doc, id)?.name ?? id);
        sinceVersion.set(entry.row.id, set);
      }
      if (!options.quiet) yield* announce(entry.row.id);
      return rev;
    });

  /** The file as it stands, named as a Version (the agent's save_version and the window's). */
  const cutVersion = (entry: Entry, version: VersionMeta) =>
    store(() =>
      db.write(entry.row.id, entry.row.rev, encode(entry.doc), entry.row.touched, version),
    );

  // A person's edit cuts a Version at most every ten minutes, named by what they changed.
  const personVersion = (entry: Entry) => {
    const latest = db.versions(entry.row.id, 1, 0)[0];
    return latest?.kind !== "person" || Date.now() - latest.at > 10 * 60_000;
  };

  const attach = (file: string, screen?: string, state?: string) =>
    Call.attach({ gluon: { kind: "design", id: gluonId(file, screen, state) } });

  // Notes: comments on a design, its shared review, and the agent's feedback tool.
  const notes = yield* makeNotes({
    db,
    fileOf: (file) => {
      const entry = library.get(file);
      return entry && { title: entry.row.title, rev: entry.row.rev, doc: entry.doc };
    },
    versionOf: (file, rev) => {
      const text = db.version(file, rev);
      return text ? decodeDoc(text) : undefined;
    },
    pinVersion: (file) =>
      Effect.gen(function* () {
        const entry = library.get(file);
        if (!entry) return yield* new StoreFailed({ cause: "file gone" });
        if (db.versions(file, 1, 0)[0]?.rev !== entry.row.rev)
          yield* cutVersion(entry, {
            by: { kind: "person", name: "You" },
            note: "Shared for review",
            kind: "person",
          });
        return entry.row.rev;
      }),
    draw: pictures.draw,
  });

  return {
    dataDir,
    db,
    lane,
    pictures,
    exports,
    library,
    proposals,
    sinceVersion,
    lastAct,
    tookBack,
    summaries,
    files,
    followed,
    follow,
    versionRead,
    aboutOf,
    openOf,
    announce,
    titled,
    inDeleted,
    resolve,
    docAtRev,
    designAt,
    ownProposal,
    agentView,
    optionView,
    putProposal,
    dropProposal,
    commit,
    cutVersion,
    personVersion,
    attach,
    notes,
  };
});

export type Core = Effect.Success<typeof makeCore>;
