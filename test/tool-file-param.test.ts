// Every tool names a design file `file`, in what it takes and what it answers.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { Design } from "../src/service.js";

const folder = join(import.meta.dirname, "..");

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
        "edit",
        "export",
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
});
