// Proposal merge and option checks through the tools: `try` walks the option it is asked about, and
// the window gets what Keep would make of a proposal after the person changed the file.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { partsOf, withPatch } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const desk = (doc: DesignFile, ink: string): DesignFile => ({
  ...doc,
  start: { screen: "home" },
  tokens: {
    modes: doc.tokens.modes,
    set: { ...doc.tokens.set, "color.brand": { type: "color", value: ink } },
  },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          ends: true,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "title", type: "text", text: "Studio desk", color: "{color.brand}" }],
          },
        },
      ],
    },
  ],
});

const title = (text: string) => ({
  op: "set",
  screen: "home",
  layers: ["title"],
  fields: { text },
});

describe("proposal merge and option checks through the tools", () => {
  test(
    "try walks the option it names, and refuses one that isn't there",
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
              patch: partsOf(desk(JSON.parse(opened.doc) as DesignFile, "#1e66f5")),
            });
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              ops: [title("Calm desk")],
              option: "A · Calm",
            });
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              ops: [{ op: "screen", id: "lost", name: "Lost", w: 390, h: 844, ends: true }],
              option: "B · Lost",
            });

            const tried = (option?: string) =>
              quark.agent
                .call(Design.try, { file: made.file, ...(option && { option }) })
                .pipe(Effect.map(answer)) as Effect.Effect<{ routes: { unreachable?: string[] } }>;
            expect((yield* tried("B · Lost")).routes.unreachable).toEqual(["lost"]);
            expect((yield* tried("A · Calm")).routes.unreachable).toBeUndefined();
            expect((yield* tried()).routes.unreachable).toBeUndefined();
            const gone = yield* Effect.flip(
              quark.agent.call(Design.try, { file: made.file, option: "Z" }),
            );
            expect(gone).toMatchObject({ code: "SCREENS_OPTION_GONE" });
          }),
        ),
      ),
    90_000,
  );

  test(
    "a proposal reaches the window merged over the person's later token change",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            const opened = yield* quark.call(Library.wholeFile, { file: made.file });
            const start = desk(JSON.parse(opened.doc) as DesignFile, "#1e66f5");
            const saved = yield* quark.call(Library.savePatch, {
              file: made.file,
              base: opened.rev,
              patch: partsOf(start),
            });
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              boundary: ["color.brand"],
              ops: [title("Mira's desk")],
            });

            // Nothing changed since the agent began: the proposal is what Keep makes.
            const waiting = yield* quark.call(Library.wholeFile, { file: made.file });
            const first = waiting.proposals[0]?.options[0];
            if (!first) throw new Error("no waiting change");
            const offered = withPatch(JSON.parse(waiting.doc) as DesignFile, first.patch);
            expect(offered.tokens.set["color.brand"]).toMatchObject({ value: "#1e66f5" });
            expect(JSON.stringify(offered.pages)).toContain("Mira's desk");

            // Mira changes the shared brand colour while the proposal waits.
            yield* quark.call(Library.savePatch, {
              file: made.file,
              base: saved.rev,
              patch: partsOf(desk(start, "#d20f39")),
            });
            const later = yield* quark.call(Library.wholeFile, { file: made.file });
            const option = later.proposals[0]?.options[0];
            if (!option) throw new Error("no waiting change");
            const merged = withPatch(JSON.parse(later.doc) as DesignFile, option.patch);
            expect(merged.tokens.set["color.brand"]).toMatchObject({ value: "#d20f39" });
            expect(JSON.stringify(merged.pages)).toContain("Mira's desk");
            // The colour is no part of the change: Keep leaves Mira's as it is.
            expect(option.patch.tokens).toBeUndefined();
          }),
        ),
      ),
    90_000,
  );
});
