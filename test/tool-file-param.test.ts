// Every tool names a design file `file`, in what it takes and what it answers.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { Design } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
/** An agent's call answers in text. */
const parsed = <T>(value: unknown) => (typeof value === "string" ? JSON.parse(value) : value) as T;

type Member = { readonly input?: { readonly fields?: Record<string, unknown> } };

describe("tool inputs", () => {
  test("no tool takes a file by any name but file", () => {
    const takes = Object.entries(Design as unknown as Record<string, Member>).map(
      ([name, member]) => [name, Object.keys(member.input?.fields ?? {})] as const,
    );
    expect(takes.length).toBeGreaterThan(8);
    for (const [name, keys] of takes) {
      expect(keys, name).not.toContain("id");
      expect(keys, name).not.toContain("fileId");
    }
    const withFile = takes.filter(([, keys]) => keys.includes("file")).map(([name]) => name);
    expect(withFile.sort()).toEqual(
      [
        "delete",
        "edit",
        "export",
        "file",
        "look",
        "outline",
        "read",
        "replay",
        "saveVersion",
        "show",
        "tokens",
        "try",
      ].sort(),
    );
  });

  test(
    "list answers each file as file, the name every tool takes",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            const listed = (yield* quark.call(Design.list, {})) as {
              files: readonly Record<string, unknown>[];
            };
            const entry = listed.files.find((item) => item.title === "Studio desk");
            expect(entry).toMatchObject({ file: made.file });
            expect(entry).not.toHaveProperty("id");
            const outline = yield* quark.call(Design.outline, { file: String(entry?.file) });
            expect(outline).toBeTruthy();
          }),
        ),
      ),
    60_000,
  );

  test(
    "while the agent's change waits, list counts the screens its outline shows",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            // A named option waits for the person.
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              ops: [{ op: "screen", id: "booked", name: "Booked", w: 390, h: 844 }],
              option: "A · Booked",
            });
            type Listed = { files: readonly { file: string; screens: number; proposal?: true }[] };
            const listed = parsed<Listed>(yield* quark.agent.call(Design.list, {}));
            const outlined = parsed<{ pages?: readonly { screens: readonly unknown[] }[] }>(
              yield* quark.agent.call(Design.outline, { file: made.file }),
            );
            expect(outlined).toMatchObject({ proposal: expect.any(String) });
            const shown = (outlined.pages ?? []).flatMap((page) => page.screens).length;
            expect(shown).toBe(2);
            expect(listed.files.find((item) => item.file === made.file)).toMatchObject({
              screens: shown,
              proposal: true,
            });
            // The person's own list still counts what they have.
            const theirs = parsed<Listed>(yield* quark.call(Design.list, {}));
            expect(theirs.files.find((item) => item.file === made.file)?.screens).toBe(1);
          }),
        ),
      ),
    60_000,
  );

  test(
    "a list that goes on says how many more and which cursor reads them",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const { agent } = yield* runQuark({ folder });
            for (let n = 0; n < 52; n++) yield* agent.call(Design.create, { title: `Desk ${n}` });
            const list = (cursor?: number) =>
              agent
                .call(Design.list, { query: "Desk", ...(cursor !== undefined && { cursor }) })
                .pipe(
                  Effect.map((answer) =>
                    parsed<{ files: unknown[]; more?: string; cursor?: number }>(answer),
                  ),
                );
            const first = yield* list();
            expect(first).toMatchObject({ more: "2 more; list again with cursor 50.", cursor: 50 });
            const rest = yield* list(first.cursor);
            expect(rest.files).toHaveLength(2);
            expect(rest).not.toHaveProperty("more");
          }),
        ),
      ),
    60_000,
  );
});
