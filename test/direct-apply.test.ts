// Agent edits apply directly by default (even after a person has touched the file);
// proposals stage only for explicit option/boundary or a concurrent-edit conflict on `base`.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { partsOf } from "../src/model/parts.js";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { Design, Feedback, Library, Notes } from "../src/service.js";
import { incomingStep } from "../ui/editor/useDesign.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) =>
  (typeof value === "string" ? JSON.parse(value) : value) as Record<string, unknown>;

const textOf = (docText: string, layerId: string): string | undefined => {
  const doc = JSON.parse(docText) as DesignFile;
  const walk = (node: Node): string | undefined => {
    if (node.id === layerId) return typeof node.text === "string" ? node.text : undefined;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  const root = doc.pages[0]?.screens[0]?.root;
  return root ? walk(root) : undefined;
};

describe("direct apply by default; proposals on option, boundary or conflict", () => {
  test("merge preserves refNotes, respects deleted pages, flags concurrent start and broken links", () => {
    const start = blankFile("matter");
    const seeded = applyOps(start, [
      { op: "asset", id: "p1", name: "ref.png", type: "image/png", w: 390, h: 844, bytes: 100 },
      { op: "page", id: "scratch", name: "Scratch" },
      { op: "screen", id: "settings", name: "Settings", w: 390, h: 844, page: "page-1" },
      {
        op: "layer",
        screen: "screen-1",
        node: { id: "cta", type: "text", text: "Go" },
      },
      {
        op: "screen",
        id: "screen-1",
        refs: { "default/dark": "p1" },
        refNotes: { "default/dark": { changing: ["cta"] } },
      },
      { op: "start", screen: "screen-1" },
    ]);
    expect(seeded.ok).toBe(true);
    if (!seeded.ok) return;
    const base = seeded.file;

    // 1. refNotes preserved when person renames screen and agent edits CTA.
    const theirsRenamed = applyOps(base, [{ op: "screen", id: "screen-1", name: "Home" }]);
    const oursCta = applyOps(base, [
      { op: "set", screen: "screen-1", layers: ["cta"], fields: { text: "Next" } },
    ]);
    if (!theirsRenamed.ok || !oursCta.ok) return;
    const mergedRef = mergeDocs(base, oursCta.file, theirsRenamed.file);
    expect(mergedRef.clashes).toEqual([]);
    expect(mergedRef.doc.pages[0]?.screens[0]?.refNotes).toEqual({
      "default/dark": { changing: ["cta"] },
    });

    // 2. Deleting Scratch on theirs is not resurrected by a stale edit on page-1.
    const theirsDelPage: DesignFile = {
      ...base,
      pages: base.pages.filter((p) => p.id !== "scratch"),
    };
    const mergedPage = mergeDocs(base, oursCta.file, theirsDelPage);
    expect(mergedPage.doc.pages.map((p) => p.id)).toEqual(["page-1"]);

    // 3. Concurrent start screen edits report a clash.
    const theirsStart = applyOps(base, [{ op: "start", screen: "settings" }]);
    const oursStart = applyOps(base, [
      { op: "screen", id: "checkout", name: "Checkout", w: 390, h: 844, page: "page-1" },
      { op: "start", screen: "checkout" },
    ]);
    if (!theirsStart.ok || !oursStart.ok) return;
    const mergedStart = mergeDocs(base, oursStart.file, theirsStart.file);
    expect(mergedStart.clashes).toContain("start screen");
    expect(mergedStart.clashParts).toContain("start");

    // 4. Stale layer deletion vs new link on that layer reports a link clash.
    const theirsLinked = applyOps(base, [
      {
        op: "link",
        from: { screen: "screen-1", layer: "cta" },
        to: { screen: "settings" },
      },
    ]);
    const oursRemoved = applyOps(base, [{ op: "remove", screen: "screen-1", layers: ["cta"] }]);
    if (!theirsLinked.ok || !oursRemoved.ok) return;
    const mergedLink = mergeDocs(base, oursRemoved.file, theirsLinked.file);
    expect(mergedLink.clashes).toContain("links");
  });

  test(
    "applies directly after person edits, merges non-conflicting stale base, and stages a proposal on conflict",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = answer(yield* quark.agent.call(Design.create, { title: "Studio desk" }));
            const file = made.file as string;

            // Seed two layers on screen-1.
            yield* quark.agent.call(Design.edit, {
              file,
              ops: [
                {
                  op: "layer",
                  screen: "screen-1",
                  node: { id: "title", type: "text", text: "Welcome" },
                },
                {
                  op: "layer",
                  screen: "screen-1",
                  node: { id: "cta", type: "text", text: "Start" },
                },
              ],
            });

            // The person edits and saves the file (setting touched = true).
            const opened = yield* quark.call(Library.wholeFile, { file });
            const doc1 = JSON.parse(opened.doc) as DesignFile;
            const personDoc1: DesignFile = {
              ...doc1,
              pages: doc1.pages.map((page) => ({
                ...page,
                screens: page.screens.map((screen) => ({
                  ...screen,
                  root: {
                    ...screen.root,
                    children: (screen.root.children ?? []).map((child) =>
                      child.id === "title" ? { ...child, text: "Mira's studio" } : child,
                    ),
                  },
                })),
              })),
            };
            const afterPerson1 = yield* quark.call(Library.savePatch, {
              file,
              base: opened.rev,
              patch: partsOf(personDoc1),
            });

            // 1. Normal agent edit applies DIRECTLY — no proposal bar, and Undo names the agent!
            const direct = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops: [
                  { op: "set", screen: "screen-1", layers: ["cta"], fields: { text: "Continue" } },
                ],
              }),
            );
            expect(direct.proposal).toBeUndefined();
            expect(direct.rev).toBe(afterPerson1.rev + 1);
            const afterDirect = yield* quark.call(Library.wholeFile, { file });
            expect(afterDirect.proposals).toEqual([]);
            expect(afterDirect.last?.kind).toBe("agent");
            expect(incomingStep(afterDirect).label).toMatch(/'s edit$/);
            expect(textOf(afterDirect.doc, "title")).toBe("Mira's studio");
            expect(textOf(afterDirect.doc, "cta")).toBe("Continue");

            // Notes fix refusal points to resolve when no proposal is waiting.
            const note = yield* quark.call(Notes.pin, {
              file,
              words: "Polish CTA.",
              screen: "screen-1",
              mode: "light",
              version: afterDirect.rev,
              from: "board",
              layer: "cta",
              box: { x: 0, y: 0, w: 100, h: 20 },
            });
            const noPropReply = answer(
              yield* quark.agent.call(Feedback.feedback, {
                file,
                reply: { note: note.n, text: "Updated CTA.", fix: true },
              }),
            );
            expect(String(noPropReply.done)).toMatch(/resolve:/);

            // 2. Stale `base` where person edited a DIFFERENT layer → auto-merges cleanly & applies directly!
            const baseBeforePerson2 = afterDirect.rev;
            const doc2 = JSON.parse(afterDirect.doc) as DesignFile;
            const personDoc2: DesignFile = {
              ...doc2,
              pages: doc2.pages.map((page) => ({
                ...page,
                screens: page.screens.map((screen) => ({
                  ...screen,
                  root: {
                    ...screen.root,
                    children: (screen.root.children ?? []).map((child) =>
                      child.id === "title" ? { ...child, text: "Tomas's studio" } : child,
                    ),
                  },
                })),
              })),
            };
            const afterPerson2 = yield* quark.call(Library.savePatch, {
              file,
              base: baseBeforePerson2,
              patch: partsOf(personDoc2),
            });

            const merged = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                base: baseBeforePerson2,
                ops: [{ op: "set", screen: "screen-1", layers: ["cta"], fields: { text: "Next" } }],
              }),
            );
            expect(merged.proposal).toBeUndefined();
            expect(merged.rev).toBe(afterPerson2.rev + 1);
            const afterMerge = yield* quark.call(Library.wholeFile, { file });
            expect(afterMerge.proposals).toEqual([]);
            expect(textOf(afterMerge.doc, "title")).toBe("Tomas's studio");
            expect(textOf(afterMerge.doc, "cta")).toBe("Next");

            // 3. Stale `base` where BOTH person and agent edited the SAME field → stages a Conflict Proposal!
            const baseBeforeConflict = afterMerge.rev;
            const doc3 = JSON.parse(afterMerge.doc) as DesignFile;
            const personDoc3: DesignFile = {
              ...doc3,
              pages: doc3.pages.map((page) => ({
                ...page,
                screens: page.screens.map((screen) => ({
                  ...screen,
                  root: {
                    ...screen.root,
                    children: (screen.root.children ?? []).map((child) =>
                      child.id === "title" ? { ...child, text: "Person title" } : child,
                    ),
                  },
                })),
              })),
            };
            yield* quark.call(Library.savePatch, {
              file,
              base: baseBeforeConflict,
              patch: partsOf(personDoc3),
            });

            const conflicted = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                base: baseBeforeConflict,
                ops: [
                  {
                    op: "set",
                    screen: "screen-1",
                    layers: ["title"],
                    fields: { text: "Agent title" },
                  },
                ],
              }),
            );
            expect(conflicted.proposal).toMatch(/Conflicts/);
            const withProposal = yield* quark.call(Library.wholeFile, { file });
            expect(withProposal.proposals).toHaveLength(1);
            expect(textOf(withProposal.doc, "title")).toBe("Person title");
            const clashOut = answer(yield* quark.agent.call(Design.outline, { file }));
            expect(String(clashOut.proposal)).toContain("Person title");
            expect(String(clashOut.proposal)).toContain("Agent title");
            const prop = withProposal.proposals[0];
            if (!prop) throw new Error("expected conflict proposal");
            const keepClash = yield* Effect.flip(
              quark.call(Library.keep, {
                file,
                proposal: prop.id,
                base: withProposal.rev,
                proposalRev: prop.rev,
              }),
            );
            expect(keepClash).toMatchObject({ code: "SCREENS_PROPOSAL_CLASHES" });

            // 4. Unknown/future `base` still refuses with FileChanged.
            yield* quark.call(Library.discard, {
              file,
              proposal: prop.id,
            });
            const missingBase = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file,
                base: 999,
                ops: [{ op: "set", screen: "screen-1", layers: ["cta"], fields: { text: "Go" } }],
              }),
            );
            expect(missingBase).toMatchObject({ code: "SCREENS_FILE_CHANGED" });
            // 5. A tokens op answers added, changed, removed and the file's total (matching outline).
            const beforeOut = answer(yield* quark.agent.call(Design.outline, { file }));
            const beforeTotal = Number(beforeOut.tokens);
            const tokEdit = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops: [
                  {
                    op: "tokens",
                    set: {
                      "color.brand-a": { type: "color", value: "#112233" },
                      "color.brand-b": { type: "color", value: "#445566" },
                      "color.text": { type: "color", modes: { light: "#101010", dark: "#f0f0f0" } },
                      "space.1": null,
                    },
                  },
                ],
              }),
            );
            const afterOut = answer(yield* quark.agent.call(Design.outline, { file }));
            expect(tokEdit.tokens).toEqual({
              added: 2,
              changed: 1,
              removed: 1,
              total: beforeTotal + 1,
            });
            expect(afterOut.tokens).toBe(beforeTotal + 1);

            // A mode-only tokens op still answers { total } even with zero added/changed/removed.
            const modeOnly = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops: [{ op: "tokens", modes: ["light", "dark", "contrast"] }],
              }),
            );
            expect(modeOnly.tokens).toEqual({ total: beforeTotal + 1 });
          }),
        ),
      ),
    90_000,
  );
});
