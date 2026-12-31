import { Call, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import {
  componentsList,
  kitAnswer,
  outline,
  readMotion,
  readScreen,
  tokensAnswer,
} from "../answers.js";
import { readComponent } from "../answers-components.js";
import { findAnswer } from "../answers-find.js";
import { atMost, differing } from "../differences.js";
import { briefAnswer } from "../model/brief.js";
import { screenById } from "../model/edit.js";
import { mergeDocs } from "../model/merge.js";
import { clashSummaryLines } from "../model/merge-parts.js";
import { specAnswer } from "../model/spec.js";
import type { DesignFile } from "../model/types.js";
import { versionAnswer } from "../model/versions.js";
import { optionNames } from "../proposals.js";
import {
  ComponentGone,
  type Design,
  LayerGone,
  MotionGone,
  ScreenGone,
  StateGone,
} from "../service.js";
import type { Core } from "./core.js";
import { pinLibrary } from "./libraries.js";
import { authorOf, type Entry, type InputOf, json } from "./shared.js";

type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

const VERSIONS_PAGE = 30;
/** What each linked library's newer saved Version changes, by name, in 6 KB for them all. */
function updatesWaiting(core: Core, entry: Entry, doc: DesignFile) {
  const latest = core.db.latestSaved();
  const libraries = Object.entries(doc.libraries ?? {});
  const news = libraries.flatMap(([kit, linked]) => {
    const version = latest.get(linked.file) ?? 0;
    if (version <= linked.rev) return [];
    const { source } = pinLibrary(core, entry, { id: kit, from: linked.file, version });
    if ("refused" in source) return [];
    const parts = (["components", "tokens", "motions"] as const).flatMap((part) => {
      const names = differing(linked[part], source.library[part]);
      return names.length ? [[part, atMost(names, 2048 / libraries.length)] as const] : [];
    });
    return parts.length ? [[kit, Object.fromEntries(parts)] as const] : [];
  });
  return Object.fromEntries(news);
}

/** What an agent reads: the outline, a screen or component, the kit, and the tokens. */
export function designRead(core: Core) {
  const { db, resolve, agentView, optionView } = core;
  return {
    outline: Effect.fn(function* ({
      file,
      page,
      find,
      versions,
      components,
      cursor,
    }: DesignIn<"outline">) {
      const entry = yield* resolve(file);
      if (versions) {
        const from = cursor ?? 0;
        const rows = db.versions(entry.row.id, VERSIONS_PAGE + 1, from);
        return json({
          rev: entry.row.rev,
          versions: rows.slice(0, VERSIONS_PAGE).map(versionAnswer),
          ...(rows.length > VERSIONS_PAGE && {
            more: `Older Versions follow; outline again with versions: true and cursor ${from + VERSIONS_PAGE}.`,
          }),
          restore:
            '{"op":"restore","version":N} first in an edit brings one back as a new revision.',
        });
      }
      const view = agentView(entry, authorOf((yield* Call).agent));
      if (components) return json(componentsList(view.doc, entry.row.rev, cursor, find));
      if (find) return json(findAnswer(view.doc, find, cursor));
      const names = optionNames(view.proposal);
      const merged = view.proposal
        ? mergeDocs(view.proposal.baseDoc, view.doc, entry.doc)
        : undefined;
      const clashes =
        merged && merged.clashParts.length > 0
          ? clashSummaryLines(merged.clashParts, entry.doc, view.doc)
          : [];
      const proposalLine = names.length
        ? `Your options wait for the person: ${names.join(", ")}. This is ${names[0]}; read, look, try and replay take option. The take_back op withdraws one or all.`
        : `Your change "${view.proposal?.note}" waits for the person to keep or discard; your edits add to it. The take_back op withdraws it.`;
      return json({
        ...outline(
          view.doc,
          entry.row.rev,
          page,
          cursor,
          db.latestSaved(),
          cursor ? {} : updatesWaiting(core, entry, view.doc),
        ),
        ...(view.proposal && {
          proposal: clashes.length
            ? `${proposalLine} Clashes with the person's edits: ${clashes.join("; ")}.`
            : proposalLine,
        }),
        ...(view.doc.brief && { brief: "read with brief: true" }),
      });
    }),
    read: Effect.fn(function* (input: DesignIn<"read">) {
      const {
        file,
        screen,
        component,
        motion,
        source,
        state,
        layer,
        depth,
        cursor,
        expand,
        width,
      } = input;
      const entry = yield* resolve(file);
      const view = yield* optionView(entry, authorOf((yield* Call).agent), input.option);
      if (input.brief) return json(briefAnswer(view.doc));
      if (motion !== undefined) {
        const answer = readMotion(view.doc, entry.row.rev, motion, source);
        return answer ? json(answer) : yield* new MotionGone({ motion });
      }
      if (component !== undefined) {
        const answer = readComponent(view.doc, entry.row.rev, component, layer, depth, cursor);
        return answer ? json(answer) : yield* new ComponentGone({ component });
      }
      const found = screen === undefined ? undefined : screenById(view.doc, screen);
      if (!found) return yield* new ScreenGone({ screen: screen ?? "" });
      if (state && state !== "default" && !found.states?.some((item) => item.id === state))
        return yield* new StateGone({ state });
      if (input.spec) {
        const at = layer ?? found.root.id;
        const spec = specAnswer(view.doc, found, {
          layer: at,
          ...(state && state !== "default" && { state }),
          ...(width !== undefined && { width }),
        });
        return spec
          ? json({
              rev: entry.row.rev,
              screen: found.id,
              ...(found.ready && { ready: true }),
              ...spec,
            })
          : yield* new LayerGone({ layer: at });
      }
      return json(
        readScreen(view.doc, entry.row.rev, found, state, layer, depth, cursor, expand, width),
      );
    }),
    kit: ({ topic, query }: DesignIn<"kit">) => Effect.succeed(kitAnswer(topic, query) as never),
    tokens: Effect.fn(function* ({ file, query, cursor, unchanged }: DesignIn<"tokens">) {
      const entry = yield* resolve(file);
      const { doc } = agentView(entry, authorOf((yield* Call).agent));
      return json(tokensAnswer(doc, query, cursor, unchanged));
    }),
  };
}
