// Options through the tools: an agent offers named directions on one base, each checked
// against its boundary; the person keeps the picked one and the brief records it.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { partsOf, withPatch } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
/** An agent's answer arrives as the text it reads. */
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const desk = (doc: DesignFile): DesignFile => ({
  ...doc,
  start: { screen: "home" },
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
          root: {
            id: "root",
            type: "frame",
            children: [
              { id: "title", type: "text", text: "Studio desk" },
              { id: "dock", type: "frame", gap: 8 },
            ],
          },
        },
      ],
    },
  ],
});

const titleIn = (doc: string) => {
  const root = (JSON.parse(doc) as DesignFile).pages[0]?.screens[0]?.root;
  return root?.children?.[0]?.text;
};

describe("options through the tools", () => {
  test(
    "two named options start from the base, keep their boundary, and Keep records the pick",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            const opened = yield* quark.call(Library.wholeFile, { file: made.file });
            const doc = desk(JSON.parse(opened.doc) as DesignFile);
            yield* quark.call(Library.savePatch, {
              file: made.file,
              base: opened.rev,
              patch: partsOf(doc),
            });
            const title = (text: string) => ({
              op: "set",
              screen: "home",
              layers: ["title"],
              fields: { text },
            });

            yield* quark.agent.call(Design.edit, {
              file: made.file,
              ops: [title("Calm desk")],
              option: "A · Calm",
              boundary: ["dock"],
            });
            const bold = answer(
              yield* quark.agent.call(Design.edit, {
                file: made.file,
                ops: [title("BOLD DESK")],
                option: "B · Bold",
              }),
            ) as { proposal: string };
            expect(bold.proposal).toMatch(/A · Calm, B · Bold/);

            // A changes the dock it promised to leave: nothing changes.
            const broken = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: made.file,
                ops: [{ op: "set", screen: "home", layers: ["dock"], fields: { gap: 20 } }],
                option: "a · calm",
              }),
            );
            expect(broken).toMatchObject({ code: "SCREENS_EDIT_REJECTED" });
            expect(broken.message).toMatch(/promised to leave dock/);
            const notThere = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: made.file,
                ops: [title("x")],
                option: "C",
                boundary: ["nav"],
              }),
            );
            expect(notThere.message).toMatch(/nav isn't a layer/);
            // A later boundary adds to the promise; it never drops dock.
            const widened = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: made.file,
                ops: [{ op: "set", screen: "home", layers: ["dock"], fields: { gap: 20 } }],
                option: "A  ·  Calm",
                boundary: ["title"],
              }),
            );
            expect(widened.message).toMatch(/promised to leave dock/);
            const unnamed = yield* Effect.flip(
              quark.agent.call(Design.edit, { file: made.file, ops: [title("x")] }),
            );
            expect(unnamed.message).toMatch(/name the one to change \(A · Calm, B · Bold\)/);

            // Each option reads and looks as itself.
            const readB = answer(
              yield* quark.agent.call(Design.read, {
                file: made.file,
                screen: "home",
                option: "B · Bold",
              }),
            ) as { tree?: unknown };
            expect(JSON.stringify(readB)).toContain("BOLD DESK");
            const gone = yield* Effect.flip(
              quark.agent.call(Design.read, { file: made.file, screen: "home", option: "Z" }),
            );
            expect(gone).toMatchObject({ code: "SCREENS_OPTION_GONE" });
            expect(gone.message).toMatch(/the options are A · Calm, B · Bold/);

            // The window sees both, each from the same base, with A's boundary.
            const waiting = yield* quark.call(Library.wholeFile, { file: made.file });
            const proposal = waiting.proposals[0];
            expect(proposal?.options.map((option) => option.name)).toEqual([
              "A · Calm",
              "B · Bold",
            ]);
            const now = JSON.parse(waiting.doc) as DesignFile;
            const offered = proposal?.options.map(({ patch }) => withPatch(now, patch));
            expect(offered?.map((doc) => titleIn(JSON.stringify(doc)))).toEqual([
              "Calm desk",
              "BOLD DESK",
            ]);
            expect(proposal?.options[0]?.boundary).toEqual(["dock"]);
            expect(proposal?.options[1]?.screens).toEqual(["home"]);

            // Options survive a restart.
            yield* quark.restart;
            const again = yield* quark.call(Library.wholeFile, { file: made.file });
            expect(again.proposals[0]?.options.map((option) => option.name)).toEqual([
              "A · Calm",
              "B · Bold",
            ]);
            if (!proposal) throw new Error("no proposal");

            const seen = { file: made.file, proposal: proposal.id, base: again.rev };
            const noPick = yield* Effect.flip(
              quark.call(Library.keep, { ...seen, proposalRev: proposal.rev }),
            );
            expect(noPick).toMatchObject({ code: "SCREENS_OPTION_GONE" });
            yield* quark.call(Library.keep, {
              ...seen,
              proposalRev: proposal.rev,
              option: "B · Bold",
            });
            const kept = yield* quark.call(Library.wholeFile, { file: made.file });
            expect(kept.proposals).toEqual([]);
            expect(titleIn(kept.doc)).toBe("BOLD DESK");
            const brief = (JSON.parse(kept.doc) as DesignFile).brief;
            expect(brief?.decisions).toMatchObject([{ text: "Picked B · Bold", by: "person" }]);
            const read = answer(
              yield* quark.agent.call(Design.read, { file: made.file, brief: true }),
            );
            expect(read).toMatchObject({
              goals: [],
              decisions: [{ text: "Picked B · Bold", by: "person" }],
            });
          }),
        ),
      ),
    90_000,
  );

  test(
    "an agent writes the brief with an op; its lines are marked as the agent's",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = answer(
              yield* quark.agent.call(Design.create, { title: "Mira's plan" }),
            ) as {
              file: string;
            };
            const none = answer(
              yield* quark.agent.call(Design.read, { file: made.file, brief: true }),
            );
            expect(none).toMatchObject({ brief: "none yet" });
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              ops: [
                {
                  op: "brief",
                  goals: ["Pair a desk in one step"],
                  tone: "Quiet",
                  decision: "Assumed one desk per person",
                },
              ],
            });
            const read = answer(
              yield* quark.agent.call(Design.read, { file: made.file, brief: true }),
            );
            expect(read).toMatchObject({
              goals: ["Pair a desk in one step"],
              tone: "Quiet",
              decisions: [{ text: "Assumed one desk per person", by: "agent" }],
            });
            const forged = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: made.file,
                ops: [{ op: "brief", decisions: [{ text: "Mira said so", by: "person", at: 1 }] }],
              }),
            );
            expect(forged.message).toMatch(/the log is the person's/);
          }),
        ),
      ),
    60_000,
  );
});
