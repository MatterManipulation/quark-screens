import { GLUON_LIMITS } from "@matter/sdk";
import { Call, Gluons, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { screenById } from "../model/edit.js";
import { type Design, ScreenGone, StateGone } from "../service.js";
import type { Core } from "./core.js";
import { authorOf, type InputOf, oneLine, parseGluon } from "./shared.js";

type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

export const DesignGluon = Gluons.of("design");
type GluonIn<K extends keyof Handlers<typeof DesignGluon>> = InputOf<
  Handlers<typeof DesignGluon>,
  K
>;

/** The agent's show: the design's card in the conversation. */
export function designShow(core: Core) {
  const { resolve, agentView, attach } = core;
  return {
    show: Effect.fn(function* ({ file, screen, state }: DesignIn<"show">) {
      const entry = yield* resolve(file);
      const doc = agentView(entry, authorOf((yield* Call).agent)).doc;
      if (screen) {
        const found = screenById(doc, screen);
        if (!found) return yield* new ScreenGone({ screen });
        if (state && state !== "default" && !found.states?.some((item) => item.id === state))
          return yield* new StateGone({ state });
      }
      yield* attach(entry.row.id, screen, state);
      return { shown: true, note: "The card is in the conversation; don't show it again." };
    }),
  };
}

/** A design as a gluon: found by title, described by file, screen and state. */
export function gluonTools(core: Core) {
  const { library, proposals, summaries } = core;
  return {
    find: Effect.fn(function* ({ query, limit }: GluonIn<"find">) {
      const needle = (query ?? "").toLowerCase();
      const items = summaries()
        .files.filter((file) => !file.archived && file.title.toLowerCase().includes(needle))
        .map((file) => ({ id: file.id, title: oneLine(file.title, GLUON_LIMITS.title) }));
      return { items: items.slice(0, limit), more: items.length > limit };
    }),
    describe: Effect.fn(function* ({ id }: GluonIn<"describe">) {
      const target = parseGluon(id);
      const entry = library.get(target.file);
      if (!entry) return { gone: true as const };
      const screen = target.screen ? screenById(entry.doc, target.screen) : undefined;
      const pending = proposals.get(target.file)?.length;
      const proposedScreen =
        !screen && target.screen
          ? proposals
              .get(target.file)
              ?.flatMap((p) => p.options)
              .map((option) => screenById(option.doc, target.screen as string))
              .find(Boolean)
          : undefined;
      if (target.screen && !screen && !proposedScreen) return { gone: true as const };
      const shown = screen ?? proposedScreen;
      const state = shown?.states?.find((item) => item.id === target.state);
      const title = [entry.row.title, shown?.name, state?.name].filter(Boolean).join(" · ");
      return {
        title: oneLine(title, GLUON_LIMITS.title),
        status: oneLine(
          pending
            ? (proposals.get(target.file) ?? []).some((p) => p.options.length > 1)
              ? "Options are waiting for your pick"
              : "A change is waiting for you"
            : `Version ${entry.row.rev}`,
          GLUON_LIMITS.status,
        ),
        ...(pending ? { needsYou: true } : {}),
      };
    }),
  };
}
