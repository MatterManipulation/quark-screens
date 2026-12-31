import { randomUUID } from "node:crypto";
import { Call, callLine, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { answerBudget, sizeOf } from "../answer-budget.js";
import { changes } from "../changes.js";
import { atMost, differences } from "../differences.js";
import type { Touched } from "../look.js";
import { cardsOf, mergeStory, storyProblem, untold } from "../model/cards.js";
import { allScreens, applyOps, type Op, screenById } from "../model/edit.js";
import { assetExtensions } from "../model/files.js";
import { sanitizeFontFamily } from "../model/font-meta.js";
import { isIcon } from "../model/icons.js";
import { effectiveTokens } from "../model/library-view.js";
import { mergeDocs } from "../model/merge.js";
import { boundaryProblem, brokenBoundary, targetOption } from "../model/options.js";
import { splitRestore } from "../model/restore.js";
import type { Asset, DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import { optionNames, type Proposal } from "../proposals.js";
import { type Design, EditRejected, FileChanged } from "../service.js";
import { fallbackFontFamily } from "../woff2.js";
import { type PathFiles, pictureOf, readPaths } from "./asset-paths.js";
import type { Core } from "./core.js";
import type { libraryKeep } from "./keep.js";
import { finishPins, type Pinned, pinLibrary } from "./libraries.js";
import { changedLook, noPicture } from "./look.js";
import {
  authorOf,
  decodeDoc,
  encode,
  type InputOf,
  json,
  oneLine,
  readPicture,
  store,
} from "./shared.js";
import { isTakeBack, makeTakeBack, takeBackOf } from "./take-back.js";

type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

// Pictures in a batch are read and named first; they reach the disk only once the whole
// batch is valid (publishAssets), so a refused batch leaves nothing behind.
type PendingAsset = {
  id: string;
  type: Asset["type"];
  w: number;
  h: number;
  bytes: Buffer;
  /** The ID the agent chose, kept as the picture's name for later batches. */
  alias?: string;
};
/** `offset` is how many ops came before these in the batch, for step numbers. Pictures come
 * as base64 `data` (small ones) or a `path`, whose file `files` already holds by the op's
 * index in the whole batch (read before the store's lane: see `edit`). */
const prepareAssets = (ops: readonly unknown[], offset: number, files: PathFiles) =>
  Effect.gen(function* () {
    const out: unknown[] = [];
    const pending: PendingAsset[] = [];
    const reject = (index: number, problems: string) =>
      new EditRejected({ step: offset + index + 1, problems: `asset: ${problems}` });
    for (const [index, raw] of ops.entries()) {
      const op = raw as Record<string, unknown>;
      if (op?.op === "motion" && op.path !== undefined) {
        const file = files.get(offset + index);
        if (!file) {
          return yield* new EditRejected({
            step: offset + index + 1,
            problems: "motion: path wasn't read; give a full path to a motion file.",
          });
        }
        if (file.bytes.includes(0)) {
          return yield* new EditRejected({
            step: offset + index + 1,
            problems: `motion: ${file.name} looks binary; give UTF-8 ES module source.`,
          });
        }
        let code: string;
        if (file.text !== undefined) {
          code = file.text;
        } else {
          try {
            code = new TextDecoder("utf-8", { fatal: true }).decode(file.bytes);
          } catch {
            return yield* new EditRejected({
              step: offset + index + 1,
              problems: `motion: ${file.name} isn't valid UTF-8.`,
            });
          }
        }
        const { path: _path, ...rest } = op;
        out.push({ ...rest, code });
        continue;
      }
      if (op?.op !== "asset") {
        out.push(raw);
        continue;
      }
      const file = files.get(offset + index);
      const name = typeof op.name === "string" ? op.name : file?.name;
      if (typeof name !== "string" || (!file && typeof op.data !== "string"))
        return yield* reject(index, "give name and data (base64), or path to a picture file.");
      const picture = file ? pictureOf(file.bytes) : readPicture(op.data as string);
      if ("refused" in picture) return yield* reject(index, picture.refused);
      const { bytes, found, id } = picture;
      const alias = typeof op.id === "string" && op.id && op.id !== id ? op.id : undefined;
      pending.push({
        id,
        type: found.type,
        w: found.w,
        h: found.h,
        bytes,
        ...(alias && { alias }),
      });
      const cleanName = oneLine(name, 120) || (found.type === "font/woff2" ? "font" : "picture");
      const family =
        found.type === "font/woff2"
          ? typeof op.family === "string" && sanitizeFontFamily(op.family)
            ? sanitizeFontFamily(op.family)
            : (found.family ?? fallbackFontFamily(cleanName))
          : undefined;
      out.push({
        op: "asset",
        id,
        ...(alias && { alias }),
        name: cleanName,
        type: found.type,
        w: found.w,
        h: found.h,
        bytes: bytes.length,
        ...(family && { family }),
        ...(found.style && { style: found.style }),
        ...(found.weight && { weight: found.weight }),
      });
    }
    // Each chosen name stands for its picture in this batch and later ones (applyOps).
    return { ops: out, pending };
  });
const publishAssets = ({ db }: Core, pending: readonly PendingAsset[]) =>
  store(() => {
    for (const item of pending)
      db.putAsset(item.id, item.type, item.w, item.h, item.bytes, assetExtensions[item.type]);
  });

/** The agent's edit: applied to the file, or staged as its proposal once the person touched it. */
export function designEdit(core: Core, discard: ReturnType<typeof libraryKeep>["discard"]) {
  const editLocked = makeEditLocked(core);
  const takeBack = makeTakeBack(core, discard);
  const picture = changedLook(core);
  return {
    // Pictures named by path are read, and the person asked about them, before the store's
    // lane: a card waiting for the person never holds up their own saves.
    // Its picture is drawn after the lane, too, once the edit is in.
    edit: Effect.fn(function* ({ look, ...input }: DesignIn<"edit">) {
      if (input.ops.some(isTakeBack)) {
        const answer = yield* takeBack(input);
        return look ? json({ ...(answer as object), look: noPicture }) : answer;
      }
      const files = yield* readPaths(input.ops, 0, core.dataDir);
      const { answer, shown } = yield* editLocked(input, files);
      if (!look) return json(answer);
      const room = answerBudget - sizeOf(answer) - 2048;
      return json({ ...answer, look: yield* picture(shown.doc, shown.touched, room) });
    }),
  };
}

/** What an edit changed, for the picture its answer carries when asked. */
type Shown = { readonly doc: DesignFile; readonly touched: readonly Touched[] };

/** Where what an edit changed is drawn: the screens and states it names, then, for what may show
 * on any screen (a token, a mode, sample rows, a motion, a library's update), all of them. */
function drawnBy(
  parts: ReturnType<typeof differences>,
  tokens: { readonly changed: number; readonly removed: number },
  doc: DesignFile,
): readonly Touched[] {
  const named = Object.fromEntries(parts);
  // One marked removed names no screen or state now, so nothing is drawn for it.
  const own = (named.changed ?? []).map((name): Touched => {
    const [screen = "", state] = name.replace(" (new)", "").split(":");
    return { screen, ...(state && { state }) };
  });
  const anywhere =
    tokens.changed + tokens.removed > 0 ||
    named.data ||
    named.motions ||
    named.also?.includes("modes") ||
    named.libraries?.some((name) => !name.includes(" "));
  return anywhere ? [...own, ...allScreens(doc).map(({ id }) => ({ screen: id }))] : own;
}

/** The edit itself, in the store's lane, with the batch's path pictures already read. */
function makeEditLocked(core: Core) {
  const { db, lane, resolve, docAtRev, ownProposal, putProposal, commit, attach, lastAct } = core;
  return Effect.fn(function* (
    { file, ops, note, base, option, boundary, story }: Omit<DesignIn<"edit">, "look">,
    files: PathFiles,
  ) {
    const entry = yield* resolve(file);
    const live = entry.doc;
    const agent = (yield* Call).agent;
    const author = authorOf(agent);
    const own = ownProposal(entry, author);
    const refuse = (problems: string) => new EditRejected({ step: 1, problems });
    const storyRefused = storyRefusal(ops.length, story, option, own, author !== null);
    if (storyRefused) return yield* refuse(storyRefused);
    const staleBase = base !== undefined && !own && base !== entry.row.rev;
    if (staleBase && author === null) return yield* new FileChanged({ rev: entry.row.rev });
    const staleDoc = staleBase ? docAtRev(entry.row.id, base) : undefined;
    if (staleBase && !staleDoc) return yield* new FileChanged({ rev: entry.row.rev });
    const baseDoc = own?.baseDoc ?? staleDoc ?? entry.doc;
    const baseRev = own?.base ?? (staleBase ? base : entry.row.rev);
    const target = targetOption(own?.options ?? [], option, baseDoc);
    if (target.kind === "refuse") return yield* refuse(target.problem);
    const before = target.options[target.index] ?? { name: "", doc: baseDoc };
    // A promise only grows: a later boundary adds to the one the person already saw.
    const promised =
      boundary || before.boundary
        ? [...new Set([...(before.boundary ?? []), ...(boundary ?? [])])]
        : undefined;
    const unknown = boundary && promised && boundaryProblem(baseDoc, promised);
    if (unknown) return yield* refuse(unknown);
    // A restore brings a saved Version back as the design the rest of the batch changes.
    const split = splitRestore(ops);
    if (split.kind === "refuse")
      return yield* new EditRejected({ step: split.step, problems: split.problem });
    const restoring = split.kind === "restore" ? split.version : undefined;
    const saved = restoring === undefined ? undefined : db.version(entry.row.id, restoring);
    const restored = saved === undefined ? undefined : decodeDoc(saved);
    if (restoring !== undefined && !restored)
      return yield* refuse(
        `restore: there's no Version ${restoring}; outline with versions: true lists them.`,
      );
    const skip = restoring === undefined ? 0 : 1;
    const prepared = yield* prepareAssets(split.kind === "restore" ? split.rest : ops, skip, files);
    // Each library a batch links is read here (file and Version); the model stays pure.
    const pins = new Map<number, Pinned>();
    for (const [index, op] of (prepared.ops as Op[]).entries())
      if (op?.op === "link_library" && typeof op.from === "string" && typeof op.id === "string")
        pins.set(index, pinLibrary(core, entry, op));
    const result = applyOps(restored ?? before.doc, prepared.ops as Op[], {
      icon: isIcon,
      by: "agent",
      now: Date.now(),
      libraries: new Map([...pins].map(([index, pin]) => [index, pin.source])),
    });
    if (!result.ok)
      return yield* new EditRejected({
        step: result.step + skip,
        problems: result.problems.map((p) => `${p.at}: ${p.message}`).join(" "),
      });
    const broken = promised ? brokenBoundary(baseDoc, result.file, promised) : [];
    if (broken.length)
      return yield* refuse(
        `this option promised to leave ${broken.slice(0, 4).join(", ")} as they are.`,
      );
    const wrongLine = (story ?? []).map((line) => storyProblem(result.file, line)).find(Boolean);
    if (wrongLine) return yield* refuse(wrongLine);
    yield* publishAssets(core, prepared.pending);
    // A batch that leaves the design as it was (a repeated send) changes nothing.
    // On a stale base, compare against the live file so requesting the old value still detects conflicts.
    const unchanged = staleBase
      ? encode(result.file) === encode(entry.doc)
      : encode(result.file) === encode(before.doc);
    // A story stages nothing new on its own: it only adds words to a change already waiting.
    if (unchanged && !boundary && !(story && own))
      return {
        answer: {
          rev: entry.row.rev,
          changed: [],
          note: "Nothing changed: the design already had all of this.",
        },
        shown: { doc: before.doc, touched: [] } satisfies Shown,
      };
    const screens = [
      ...new Set([
        ...(restoring === undefined ? [] : changes(before.doc, result.file).screens),
        ...result.touched.map((item) => item.screen),
      ]),
    ];
    const names = screens.map((id) => screenById(result.file, id)?.name ?? id);
    const summary = oneLine(
      note ??
        (restoring !== undefined
          ? `Restored Version ${restoring}`
          : names.length
            ? `Changed ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`
            : "Changed the file's tokens, links, data or checks"),
      200,
    );
    const staged = option !== undefined || boundary !== undefined || story !== undefined;
    // Apply directly by default; stage a proposal only for explicit options/boundaries,
    // an already-open proposal, or a concurrent-edit conflict against a moved `base`.
    let mergedDirect = result.file;
    let conflict = false;
    if (staleBase && author !== null) {
      if (restoring !== undefined || staged) {
        conflict = !staged;
      } else {
        const merged = mergeDocs(baseDoc, result.file, entry.doc);
        if (merged.clashes.length > 0) {
          conflict = true;
        } else {
          const checked = checkFile(merged.doc, { icon: isIcon });
          if (checked.ok) mergedDirect = checked.value;
          // Cross-part invariant broken against the moved file: ask the agent to re-read rather
          // than staging a proposal that Keep would reject without a clash choice.
          else return yield* new FileChanged({ rev: entry.row.rev });
        }
      }
    }
    // Only an edit that goes ahead saves the libraries it linked at their heads.
    yield* finishPins(core, [...pins.values()], author);
    const propose = author !== null && (own !== undefined || staged || conflict);
    let rev = entry.row.rev;
    const options = target.options.map((item, index) =>
      index === target.index
        ? { ...item, doc: result.file, ...(promised && { boundary: promised }) }
        : item,
    );
    // An earlier line whose screen, state or layer this edit took away goes with it.
    const told =
      story || own?.story
        ? mergeStory(own?.story ?? [], story ?? []).filter(
            (line) => !storyProblem(result.file, line),
          )
        : undefined;
    // The agent is told when the person answers; the latest call's is the one still there.
    const offered = { ...(agent && { agent }), ...(told && { story: told }) };
    if (propose && author)
      yield* putProposal(
        entry.row.id,
        own
          ? {
              ...own,
              rev: own.rev + 1,
              options,
              note: note ? summary : own.note,
              at: Date.now(),
              ...offered,
            }
          : {
              id: randomUUID().slice(0, 8),
              base: baseRev,
              baseDoc,
              rev: 1,
              by: author,
              note: summary,
              at: Date.now(),
              options,
              ...offered,
            },
      );
    else {
      if (author)
        lastAct.set(entry.row.id, { rev: entry.row.rev + 1, kind: "agent", by: author.name });
      rev = yield* commit(entry, mergedDirect, {
        touched: false,
        version: {
          by: author,
          note: summary,
          kind: restoring === undefined ? "agent" : "restore",
        },
      }).pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            if (author) lastAct.delete(entry.row.id);
          }),
        ),
      );
    }
    const named = options.map((item) => item.name).filter(Boolean);
    const finalDoc = propose ? result.file : mergedDirect;
    // The change waiting, or the file: each as this edit found it.
    const foundDoc = propose ? before.doc : live;
    const first = result.touched[0];
    if (first && screenById(finalDoc, first.screen))
      yield* attach(entry.row.id, first.screen, first.state);
    else yield* attach(entry.row.id);
    const counted = changes(foundDoc, finalDoc);
    const parts = differences(foundDoc, finalDoc, counted);
    const hasTokensOp = (prepared.ops as Op[]).some((op) => op.op === "tokens");
    const tokens =
      counted.tokens || hasTokensOp
        ? {
            ...(counted.tokenDiff.added && { added: counted.tokenDiff.added }),
            ...(counted.tokenDiff.changed && { changed: counted.tokenDiff.changed }),
            ...(counted.tokenDiff.removed && { removed: counted.tokenDiff.removed }),
            total: Object.keys(effectiveTokens(finalDoc).set).length,
          }
        : undefined;
    // Missing words are never refused: the answer names what has none yet.
    const wordless =
      propose && told && options.length === 1 && options[0]?.name === ""
        ? untold(cardsOf(baseDoc, result.file, told, summary), told)
        : [];
    const shown: Shown = { doc: finalDoc, touched: drawnBy(parts, counted.tokenDiff, finalDoc) };
    const answer = {
      rev,
      ...(restoring !== undefined && { restored: restoring }),
      ...Object.fromEntries(
        parts.map(([part, names]) => [
          part,
          atMost(names, 4096, "; outline and read show the design now"),
        ]),
      ),
      ...(tokens && { tokens }),
      // The ID to use in src, ref and refs: the one chosen, else the stored one.
      ...(prepared.pending.length && {
        pictures: prepared.pending.map((item) => item.alias ?? item.id),
      }),
      ...(result.notes.length && { notes: result.notes }),
      ...(propose && {
        proposal: named.length
          ? `Options waiting for the person's pick: ${named.join(", ")}. Look at each with option.`
          : conflict
            ? "Conflicts with newer edits; waiting for the person to Keep or Discard."
            : told
              ? "Waiting for the person to judge it card by card; your next edits add to it."
              : "Waiting for the person to Keep it; your next edits add to it.",
      }),
      ...(wordless.length && {
        story: `No story line yet for ${wordless.join(", ")}: add one each (story alone, no ops) so the person knows what to look at.`,
      }),
      card: "shown to the person",
    };
    return { answer, shown };
  }, lane.withPermit);
}

/** Why `story` can't go with this edit, in plain words; undefined when it can. */
function storyRefusal(
  ops: number,
  story: readonly unknown[] | undefined,
  option: string | undefined,
  own: Proposal | undefined,
  byAgent: boolean,
): string | undefined {
  if (!story) return ops ? undefined : "ops: give at least one op, or story alone.";
  if (!byAgent) return "story: only an agent offers a change.";
  if (option !== undefined || optionNames(own).length)
    return "story: it is for one change; named options are picked whole, so leave option out.";
  if (!ops && !own) return "story: you have no waiting change on this file; send ops with it.";
}

export const editDescribe =
  ({ library }: Core) =>
  ({ file, ops }: DesignIn<"edit">) => {
    const entry =
      library.get(file) ?? [...library.values()].find((item) => item.row.title === file);
    if (!entry) return Effect.succeed(undefined);
    if (!ops.some(isTakeBack)) return Effect.succeed(callLine`Edit ${entry.row.title}`);
    const asked = takeBackOf({ ops });
    return Effect.succeed(
      "option" in asked && asked.option !== undefined
        ? callLine`Take back option ${asked.option} on ${entry.row.title}`
        : callLine`Take back its waiting change to ${entry.row.title}`,
    );
  };
