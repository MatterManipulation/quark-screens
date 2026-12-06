// `look against` pages its facts: the first answer carries the picture, each case's verdict,
// counts and worst layers; a cursor page carries every fact alone.
import { Call } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { answerBudget, sizeOf } from "../src/answer-budget.js";
import { factsPage, firstPage } from "../src/look-pages.js";
import type { DesignFile } from "../src/model/types.js";
import type { Core } from "../src/tools/core.js";
import { designLook } from "../src/tools/look.js";

const doc = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        {
          id: "desk",
          name: "Studio desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [] },
        },
      ],
    },
  ],
} as unknown as DesignFile;

/** Enough facts that they take more than one page. */
const facts = Array.from({ length: 400 }, (_, index) => ({
  status: index < 12 ? "moved" : "same",
  words: `row-${index + 1} · ${index < 12 ? "moved: reference 3 px lower" : "same"} · ΔE 2.4 · similarity 0.99 · in Mira's plant list row · x 0–390, y ${index * 2}–${index * 2 + 20}`,
}));

const report = {
  cases: [
    {
      screen: "desk",
      mode: "light",
      size: "390×844",
      diff: {
        verdict: "differs",
        tolerance: 1,
        mismatch: 3.2,
        counts: { moved: 12, same: 388 },
        facts,
        leftovers: ["x 10–380, y 600–601 · in card · only in the reference"],
      },
    },
  ],
};

function core(): Core {
  return {
    db: { assetsDir: "/tmp/none" },
    pictures: { draw: () => Effect.succeed({ png: "AAAA", report }) },
    resolve: () => Effect.succeed({}),
    optionView: () => Effect.succeed({ doc }),
  } as unknown as Core;
}

async function look(input: Record<string, unknown>) {
  const attached: unknown[] = [];
  const call = {
    attach: (...parts: readonly unknown[]) => Effect.sync(() => void attached.push(...parts)),
    id: "call",
    caller: { kind: "agent" },
    agent: undefined,
    ownAgent: undefined,
  };
  const run = designLook(core()).look({
    file: "desk",
    screen: "desk",
    against: true,
    ...input,
  } as never);
  const answer = await Effect.runPromise(
    Effect.provideService(run as Effect.Effect<unknown, unknown, Call>, Call, call as never),
  );
  return { answer: answer as Record<string, unknown>, attached };
}

describe("paging look's facts", () => {
  test("the first page has the picture, the verdict, counts and the worst 10", async () => {
    const { answer, attached } = await look({});
    expect(attached).toHaveLength(1);
    const diff = (answer.cases as { diff: Record<string, unknown> }[])[0]?.diff;
    expect(diff?.verdict).toBe("differs");
    expect(diff?.layers).toBe("400 layers: 12 moved, 388 same");
    expect(diff?.worst).toHaveLength(10);
    expect(String((diff?.worst as string[] | undefined)?.[0])).toContain("row-1 · moved");
    expect(diff?.leftovers).toEqual(["x 10–380, y 600–601 · in card · only in the reference"]);
    // 12 moved and 1 leftover say something; the first page names 10 and the leftover, and
    // its cursor picks up after them.
    expect(answer.facts).toBe(
      "2 more facts (every layer, worst first); look again with the same arguments and cursor 11.",
    );
    expect(answer.cursor).toBe(11);
  });

  test("a cursor past the end says how many there are; without against it says what to add", async () => {
    const past = await look({ cursor: 5000 });
    expect(past.answer.facts).toEqual({
      list: [],
      more: "No facts from 5000: there are 401, from cursor 0.",
    });
    const bare = await look({ cursor: 0, against: false });
    expect(bare.attached).toEqual([]);
    expect(bare.answer).toEqual({
      facts: "cursor pages facts against a reference: add against: true.",
    });
  });

  test("the first page's cursor resumes after what it showed, inside the budget", async () => {
    const first = await look({});
    const { answer, attached } = await look({ cursor: first.answer.cursor });
    expect(attached).toEqual([]);
    expect(Object.keys(answer)).toEqual(["facts"]);
    const page = answer.facts as { list: string[]; cursor: number };
    // Rows 11 and 12 are the moved ones not named yet; then every layer alike.
    expect(page.list[0]).toContain("row-11 · moved");
    expect(page.list[1]).toContain("row-12 · moved");
    expect(page.list[2]).toContain("row-13 · same");
    expect(page.list.join(" ")).not.toContain("row-1 ·");
    expect(sizeOf(answer)).toBeLessThanOrEqual(answerBudget);
    // The other 390 fit in this page: 401 facts and leftovers, 11 shown first.
    expect(page.list).toHaveLength(390);
    expect(page.cursor).toBeUndefined();
  });

  test("24 cases with long names and many problems keep the whole answer in budget", () => {
    const id = (j: number) =>
      `workspace-member-access-registration-dialog-${j}/personal-email-invitation-warning`;
    const many = {
      cases: Array.from({ length: 24 }, (_, i) => ({
        screen: "studio-desk",
        state: `members-${Math.floor(i / 2)}`,
        mode: i % 2 ? "light" : "dark",
        problems: Array.from({ length: 12 }, (_, j) => `${id(j)}: contrast 2.4:1 (needs 4.5:1)`),
        diff: {
          ...report.cases[0]?.diff,
          facts: Array.from({ length: 200 }, (_, j) => ({
            status: "redrawn",
            words: `${id(j)} · redrawn: drawn differently · similarity 0.97 · x 30–240, y 15–75`,
          })),
        },
      })),
    } as never as Parameters<typeof firstPage>[0];
    const first = firstPage(many);
    expect(sizeOf(first.page)).toBeLessThanOrEqual(answerBudget - 2 * 1024);
    const next = factsPage(many, first.cursor);
    expect(sizeOf(next)).toBeLessThanOrEqual(answerBudget);
    expect(next?.list[0]).toBeDefined();
    // What the first page showed isn't listed again.
    const shown = (first.page.cases ?? []).flatMap(
      (item) => (item as { diff?: { worst?: string[] } }).diff?.worst ?? [],
    );
    for (const words of shown) expect(next?.list.some((line) => line.endsWith(words))).toBe(false);
  });
});
