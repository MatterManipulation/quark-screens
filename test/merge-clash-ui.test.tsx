// @vitest-environment jsdom
// Clash dialog (per-field words and side choices) and agent clash text (outline + feedback).
import { join } from "node:path";
import { runQuark, testWindowPort } from "@matter/testing";
import * as Effect from "effect/Effect";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { partsOf } from "../src/model/parts.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Feedback, Library, Notes } from "../src/service.js";
import { ClashChoice } from "../ui/editor/keep/ClashChoice.js";
import { clashHeading, partSide } from "../ui/editor/keep/values.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const base: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.accent": { type: "color", modes: { light: "#2255ff", dark: "#7799ff" } },
      "color.ink": { type: "color", value: "#111111" },
    },
  },
  pages: [
    {
      id: "p1",
      name: "Main",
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
            children: [
              { id: "title", name: "Title", type: "text", text: "Plants", color: "{color.ink}" },
              { id: "cta", name: "Button", type: "text", text: "Save", fill: "#2255ff" },
            ],
          },
        },
      ],
    },
  ],
};

function edit(doc: DesignFile, ops: Parameters<typeof applyOps>[1]): DesignFile {
  const done = applyOps(doc, ops);
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done.file;
}

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

describe("per-field clash dialog", () => {
  test("partSide and clashHeading format layer fields, colours, placement and removal in plain words", () => {
    const yours = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
      { op: "set", screen: "home", layers: ["cta"], fields: { fill: "#ff3366" } },
      { op: "move", screen: "home", layer: "cta", parent: "root", at: 0 },
    ]);
    const agent = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Your plants" } },
      { op: "set", screen: "home", layers: ["cta"], fields: { fill: "{color.accent}" } },
    ]);
    const removed = edit(base, [{ op: "remove", screen: "home", layers: ["cta"] }]);

    expect(clashHeading("layer:home/title.text", yours, agent, [])).toBe("Title · Text");
    expect(clashHeading("layer:home/cta.fill", yours, agent, [])).toBe("Button · Fill");
    expect(clashHeading("layer:home/cta.place", yours, agent, [])).toBe("Button · Position");
    expect(partSide(yours, "layer:home/title.text", "light", agent)).toEqual({
      kind: "words",
      words: "Mira's plants",
    });
    expect(partSide(agent, "layer:home/title.text", "light", yours)).toEqual({
      kind: "words",
      words: "Your plants",
    });
    expect(partSide(yours, "layer:home/cta.fill", "light", agent)).toEqual({
      kind: "color",
      paint: "#ff3366",
      words: "FF3366",
    });
    expect(partSide(agent, "layer:home/cta.fill", "light", yours)).toEqual({
      kind: "color",
      paint: "#2255ff",
      words: "light 2255FF",
      via: "accent",
    });
    expect(partSide(yours, "layer:home/cta.place", "light", agent)).toEqual({
      kind: "words",
      words: "1st in Home",
    });
    expect(partSide(removed, "layer:home/cta", "light", yours)).toEqual({
      kind: "none",
      words: "Removed",
    });
  });

  test("ClashChoice renders per-field heading and both values, and returns chosen mine part IDs", async () => {
    const yours = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
      {
        op: "tokens",
        set: { "color.accent": { type: "color", modes: { light: "#ff3366", dark: "#ff7799" } } },
      },
    ]);
    const agent = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Your plants" } },
      {
        op: "tokens",
        set: { "color.accent": { type: "color", modes: { light: "#1144dd", dark: "#5577ee" } } },
      },
    ]);
    const merged = mergeDocs(base, agent, yours);
    expect(merged.clashParts).toEqual(["layer:home/title.text", "token:color.accent"]);

    let keptMine: readonly string[] | undefined;
    const run = testWindowPort();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const win = run.window(
      <ClashChoice
        clashes={merged.clashParts}
        names={merged.clashes}
        parts={[]}
        current={yours}
        proposed={agent}
        mode="light"
        assetUrlOf={() => () => undefined}
        busy={false}
        onCancel={() => undefined}
        onKeep={(mine) => {
          keptMine = mine;
        }}
      />,
    );
    await act(async () => root.render(win.element));
    cleanup = async () => {
      await act(async () => root.unmount());
      container.remove();
    };

    // ModalBackdrop portals into document.body.
    const text = document.body.textContent ?? "";
    expect(text).toContain("Title · Text");
    expect(text).toContain("Mira's plants");
    expect(text).toContain("Your plants");
    expect(text).toContain("color.accent");
    expect(text).toContain("Yours");
    expect(text).toContain("The agent's");

    // Pick "Yours" on Title · Text (leave color.accent on "The agent's") and click Keep.
    const radios = [...document.body.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const titleYours = radios.find(
      (input) => input.name === "layer:home/title.text" && !input.checked,
    );
    if (!titleYours) throw new Error("missing Yours radio for Title · Text");
    await act(async () => titleYours.click());
    const keepBtn = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent === "Keep",
    );
    if (!keepBtn) throw new Error("missing Keep button");
    await act(async () => keepBtn.click());
    expect(keptMine).toEqual(["layer:home/title.text"]);
  });
});

describe("agent clash text in outline and feedback", () => {
  test(
    "same-screen different layers show no clash; same field names the clash briefly in outline and feedback",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = answer(yield* quark.agent.call(Design.create, { title: "Plants" }));
            const file = made.file as string;
            const opened = yield* quark.call(Library.wholeFile, { file });
            yield* quark.call(Library.savePatch, {
              file,
              base: opened.rev,
              patch: partsOf(base),
            });

            // Agent proposes a change to Button on the same screen.
            yield* quark.agent.call(Design.edit, {
              file,
              boundary: [],
              ops: [{ op: "set", screen: "home", layers: ["cta"], fields: { text: "Try again" } }],
            });

            // Person edits Title on the SAME screen (different layer!).
            const rev2 = yield* quark.call(Library.wholeFile, { file });
            const personDoc = edit(JSON.parse(rev2.doc) as DesignFile, [
              { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
            ]);
            const rev3 = yield* quark.call(Library.savePatch, {
              file,
              base: rev2.rev,
              patch: partsOf(personDoc),
            });

            // Outline reports NO clashes (different layers on one screen).
            const outClean = answer(yield* quark.agent.call(Design.outline, { file }));
            expect(outClean.proposal).toBe(
              'Your change "Changed Home" waits for the person to keep or discard; your edits add to it. The take_back op withdraws it.',
            );

            // Pin a note and link the waiting proposal as its fix.
            const note = yield* quark.call(Notes.pin, {
              file,
              words: "Update the heading too.",
              screen: "home",
              mode: "light",
              version: rev3.rev,
              from: "board",
              layer: "title",
              box: { x: 0, y: 0, w: 120, h: 30 },
            });
            yield* quark.agent.call(Feedback.feedback, {
              file,
              reply: { note: note.n, text: "Fixing the CTA first.", fix: true },
            });

            // Now the agent ALSO edits Title · Text to a different value → clash on Title · Text!
            yield* quark.agent.call(Design.edit, {
              file,
              ops: [
                { op: "set", screen: "home", layers: ["title"], fields: { text: "Your plants" } },
              ],
            });

            const outClash = answer(yield* quark.agent.call(Design.outline, { file }));
            expect(outClash.proposal).toContain("Title · Text");
            expect(outClash.proposal).toContain("Mira's plants");
            expect(outClash.proposal).toContain("Your plants");

            const fbList = answer(yield* quark.agent.call(Feedback.feedback, { file }));
            expect(fbList.clashes).toEqual([
              "Title · Text: person 'Mira's plants', yours 'Your plants'",
            ]);
            expect(fbList.notes[0]?.fix).toContain("Title · Text");

            const fbNote = answer(
              yield* quark.agent.call(Feedback.feedback, { file, note: note.n }),
            );
            expect(fbNote.fix).toContain(
              "Title · Text: person 'Mira's plants', yours 'Your plants'",
            );

            // Keep with Yours on Title · Text keeps Button ("Try again") and preserves Mira's Title!
            const waiting = yield* quark.call(Library.wholeFile, { file });
            const prop = waiting.proposals[0];
            if (!prop) throw new Error("no proposal");
            const seen = {
              file,
              proposal: prop.id,
              base: waiting.rev,
              proposalRev: prop.rev,
            };
            const clashErr = yield* Effect.flip(quark.call(Library.keep, seen));
            expect(clashErr).toMatchObject({
              code: "SCREENS_PROPOSAL_CLASHES",
              names: ["Title · Text"],
              parts: ["layer:home/title.text"],
            });

            const kept = yield* quark.call(Library.keep, {
              ...seen,
              replace: true,
              mine: ["layer:home/title.text"],
            });
            const after = yield* quark.call(Library.wholeFile, { file });
            expect(after.rev).toBe(kept.rev);
            const afterDoc = JSON.parse(after.doc) as DesignFile;
            const home = screenById(afterDoc, "home");
            expect(home && findNode(home.root, "title")?.text).toBe("Mira's plants");
            expect(home && findNode(home.root, "cta")?.text).toBe("Try again");

            // Undo of that Keep restores the exact pre-Keep document!
            yield* quark.call(Library.savePatch, {
              file,
              base: after.rev,
              patch: partsOf(personDoc),
            });
            const undone = yield* quark.call(Library.wholeFile, { file });
            expect(JSON.parse(undone.doc)).toEqual(personDoc);
          }),
        ),
      ),
    90_000,
  );
});
