// The files a window or a card follows: the backend knows of each only while something follows it.
import { defineQuark } from "@matter/sdk/backend";
import { startQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { expect, test, vi } from "vitest";
import { type Core, makeCore } from "../src/tools/core.js";

// Notes list themselves in Matter's palette, which a quark run in the test's own process lacks.
vi.mock("../src/comments.js", async () => {
  const { succeed } = await import("effect/Effect");
  return { makeNotes: () => succeed({}) };
});

test("a file nothing follows any more is let go, and one still followed is not", () => {
  let core: Core | undefined;
  const start = Effect.map(makeCore, (made) => {
    core = made;
    return [];
  });
  /** Follows `file` until the scope around it closes, as a window does. */
  const open = (file: string) =>
    Effect.suspend(() => {
      const state = {
        get: Effect.succeed(null),
        set: () => Effect.void,
        change: () => Effect.void,
      };
      return core ? core.follow(file, state, () => null) : Effect.die("no core");
    });
  const followed = () => [...(core?.followed.keys() ?? [])];
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* startQuark(defineQuark({ services: [], start }));
        yield* open("kept");
        for (let visit = 0; visit < 2; visit++) {
          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* open("left");
              yield* Effect.scoped(open("left"));
              expect(followed()).toEqual(["kept", "left"]);
            }),
          );
          expect(followed()).toEqual(["kept"]);
        }
      }),
    ),
  );
});
