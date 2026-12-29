// Partial Keep through the quark: An agent's fix waits while
// Mira changes an unrelated headline and a token the fix shares; she keeps the fixed screen,
// sees the clash by part, keeps her own accent, and the rest stays waiting on the new base.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { screenById } from "../src/model/edit.js";
import { partsOf } from "../src/model/parts.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";

const folder = join(import.meta.dirname, "..");

const desk = (doc: DesignFile): DesignFile => ({
  ...doc,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.accent": { type: "color", modes: { light: "#2255ff", dark: "#7799ff" } },
      "color.paper": { type: "color", value: "#ffffff" },
    },
  },
  start: { screen: "home" },
  pages: [
    {
      id: "p1",
      name: "Pairing",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            fill: "{color.paper}",
            children: [{ id: "headline", type: "text", text: "Studio desk" }],
          },
        },
        {
          id: "failed",
          name: "Pairing failed",
          w: 390,
          h: 844,
          x: 500,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "why", type: "text", text: "Failed", color: "{color.accent}" }],
          },
        },
      ],
    },
  ],
});

const words = (doc: string, screen: string, layer: string) => {
  const found = screenById(JSON.parse(doc) as DesignFile, screen);
  return found ? findNode(found.root, layer)?.text : undefined;
};
const tokenIn = (doc: string, name: string) => (JSON.parse(doc) as DesignFile).tokens.set[name];

describe("partial Keep through the quark", () => {
  test(
    "keep the fixed screen with its token, see the shared token clash, keep yours, the rest waits",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            const opened = yield* quark.call(Library.wholeFile, { file: made.file });
            yield* quark.call(Library.savePatch, {
              file: made.file,
              base: opened.rev,
              patch: partsOf(desk(JSON.parse(opened.doc) as DesignFile)),
            });

            // The agent's staged fix (promising to leave home untouched): a Retry in a new token, a darker accent, and a paper tint.
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              boundary: ["home"],
              ops: [
                {
                  op: "tokens",
                  set: {
                    "color.retry": { type: "color", value: "#118844" },
                    "color.accent": { type: "color", modes: { light: "#1144dd", dark: "#5577ee" } },
                    "color.paper": { type: "color", value: "#fafafa" },
                  },
                },
                { op: "set", screen: "failed", layers: ["why"], fields: { text: "No answer" } },
                {
                  op: "layer",
                  screen: "failed",
                  parent: "root",
                  node: { id: "retry", type: "text", text: "Try again", color: "{color.retry}" },
                },
              ],
            });

            // Meanwhile Mira changes Home's headline and, separately, the accent.
            const before = yield* quark.call(Library.wholeFile, { file: made.file });
            const hers = JSON.parse(before.doc) as DesignFile;
            const edited: DesignFile = {
              ...hers,
              tokens: {
                ...hers.tokens,
                set: {
                  ...hers.tokens.set,
                  "color.accent": { type: "color", modes: { light: "#ff3366", dark: "#ff7799" } },
                },
              },
              pages: hers.pages.map((page) => ({
                ...page,
                screens: page.screens.map((screen) =>
                  screen.id === "home"
                    ? {
                        ...screen,
                        root: {
                          ...screen.root,
                          children: [{ id: "headline", type: "text", text: "Hello Mira" }],
                        },
                      }
                    : screen,
                ),
              })),
            };
            yield* quark.call(Library.savePatch, {
              file: made.file,
              base: before.rev,
              patch: partsOf(edited),
            });

            const waiting = yield* quark.call(Library.wholeFile, { file: made.file });
            const proposal = waiting.proposals[0];
            if (!proposal) throw new Error("no proposal");
            const parts = proposal.options[0]?.parts ?? [];
            expect(parts.map((part) => part.id)).toEqual([
              "screen:failed",
              "token:color.accent",
              "token:color.paper",
              "token:color.retry",
            ]);
            expect(parts[0]?.needs).toEqual(["token:color.accent", "token:color.retry"]);

            const seen = {
              file: made.file,
              proposal: proposal.id,
              base: waiting.rev,
              proposalRev: proposal.rev,
            };
            const clash = yield* Effect.flip(
              quark.call(Library.keep, { ...seen, parts: ["screen:failed"] }),
            );
            expect(clash).toMatchObject({
              code: "SCREENS_PROPOSAL_CLASHES",
              names: ["color.accent"],
              parts: ["token:color.accent"],
            });

            const done = yield* quark.call(Library.keep, {
              ...seen,
              parts: ["screen:failed"],
              mine: ["token:color.accent"],
            });
            const after = yield* quark.call(Library.wholeFile, { file: made.file });
            expect(after.rev).toBe(done.rev);
            expect(words(after.doc, "failed", "retry")).toBe("Try again");
            expect(words(after.doc, "home", "headline")).toBe("Hello Mira");
            expect(tokenIn(after.doc, "color.accent")?.modes?.light).toBe("#ff3366");
            expect(tokenIn(after.doc, "color.retry")?.value).toBe("#118844");
            expect(tokenIn(after.doc, "color.paper")?.value).toBe("#ffffff");

            // The paper tint wasn't chosen: it still waits, on the new base, and can go.
            const rest = after.proposals[0];
            expect(rest?.id).toBe(proposal.id);
            expect(rest?.rev).toBe(proposal.rev + 1);
            expect(rest?.base).toBe(done.rev);
            expect(rest?.options[0]?.parts?.map((part) => part.id)).toEqual(["token:color.paper"]);
            expect(rest?.options[0]?.screens).toEqual([]);

            // The old revisions the person saw no longer keep anything.
            const stale = yield* Effect.flip(quark.call(Library.keep, seen));
            expect(stale).toMatchObject({ code: "SCREENS_FILE_CHANGED" });

            yield* quark.call(Library.discard, { file: made.file, proposal: proposal.id });
            const clean = yield* quark.call(Library.wholeFile, { file: made.file });
            expect(clean.proposals).toEqual([]);
            expect(tokenIn(clean.doc, "color.paper")?.value).toBe("#ffffff");
          }),
        ),
      ),
    90_000,
  );
});
