import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Semaphore from "effect/Semaphore";
import { expect, test } from "vitest";
import type { Bundle } from "../src/archive/format.js";
import type { DesignFile } from "../src/model/types.js";
import sample from "../src/sample.json" with { type: "json" };
import { openStore } from "../src/store.js";
import { makeCarry } from "../src/tools/carry.js";
import type { Core } from "../src/tools/core.js";

const bundle: Bundle = {
  title: "Desk",
  rev: 1,
  touched: true,
  doc: sample as unknown as DesignFile,
  versions: [],
  notes: [],
  assets: new Map(),
};

test("a file whose restore is stopped while it is written still shows in the library", async () => {
  // Arrange: whoever asked goes away in the middle of the write.
  const dir = mkdtempSync(join(tmpdir(), "screens-bring-in-"));
  const store = openStore(dir);
  const library = new Map<string, unknown>();
  let stop: Promise<unknown> | undefined;
  let asked: Fiber.Fiber<unknown, unknown> | undefined;
  const db = {
    ...store,
    importFile(row: Parameters<typeof store.importFile>[0]) {
      if (asked) stop = Effect.runPromise(Fiber.interrupt(asked));
      store.importFile(row);
    },
  };
  const lane = await Effect.runPromise(Semaphore.make(1));
  const announce = () => Effect.void;
  const carry = makeCarry({ dataDir: dir, db, lane, library, announce } as unknown as Core);
  try {
    // Act
    asked = Effect.runFork(carry.bringIn(bundle, "Desk") as Effect.Effect<unknown, unknown>);
    await Effect.runPromise(Fiber.await(asked));
    await stop;
    // Assert
    expect(stop).toBeDefined();
    expect([...library.keys()]).toEqual(store.files().map((file) => file.id));
    expect(library.size).toBe(1);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
