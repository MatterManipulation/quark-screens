// Notes on a design: boxes, order, replies, resolving, and what an agent reads of them.
import { describe, expect, test } from "vitest";
import { withMarker } from "../src/comments.js";
import { feedbackAnswer, noteAnswer, whereLine } from "../src/comments-answer.js";
import {
  boxFrom,
  cleanWords,
  cropOf,
  filtered,
  isRegion,
  keptFix,
  type Note,
  nextNumber,
  notesAt,
  readNote,
  reopened,
  resolvedBy,
  sampleWords,
  withReply,
} from "../src/model/comments.js";
import type { DesignFile } from "../src/model/types.js";

const doc = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  pages: [
    {
      id: "p",
      name: "Flows",
      screens: [
        {
          id: "pair",
          name: "Pairing",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "retry", type: "text", text: "Retry" }],
          },
          states: [
            {
              id: "failed",
              name: "Failed",
              delta: { add: [{ id: "error", type: "text", text: "Couldn't reach it" }] },
            },
          ],
        },
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 500,
          y: 0,
          root: { id: "root", type: "frame", children: [] },
        },
      ],
    },
  ],
} as unknown as DesignFile;

const person = { kind: "person" as const, name: "You" };
const mira = { kind: "agent" as const, name: "Mira" };

const note = (n: number, extra: Partial<Note> = {}): Note => ({
  n,
  words: `Note ${n}`,
  by: person,
  at: 1_700_000_000_000 + n,
  where: { screen: "pair", state: "failed", mode: "dark", version: 3, from: "board" },
  box: { x: 10, y: 20, w: 100, h: 40 },
  replies: [],
  ...extra,
});

describe("note boxes", () => {
  test("a drag becomes a box in whole pixels inside the screen, either way round", () => {
    expect(boxFrom({ x: 300.4, y: 900 }, { x: 100.6, y: 800 }, { w: 390, h: 844 })).toEqual({
      x: 101,
      y: 800,
      w: 199,
      h: 44,
    });
    expect(boxFrom({ x: -20, y: -5 }, { x: 10, y: 10 }, { w: 390, h: 844 })).toEqual({
      x: 0,
      y: 0,
      w: 10,
      h: 10,
    });
  });

  test("a short drag is a click, not a region", () => {
    expect(isRegion({ x: 0, y: 0, w: 4, h: 40 })).toBe(false);
    expect(isRegion({ x: 0, y: 0, w: 40, h: 40 })).toBe(true);
  });

  test("a crop keeps room round what the note points at, inside the screen", () => {
    expect(cropOf({ x: 10, y: 100, w: 50, h: 20 }, { w: 390, h: 844 })).toEqual({
      x: 0,
      y: 76,
      w: 84,
      h: 68,
    });
  });

  test("the marker a crop is cut to is added to its screen alone", () => {
    const marked = withMarker(doc, "pair", { x: 1, y: 2, w: 3, h: 4 });
    const [pair, home] = marked.pages[0]?.screens ?? [];
    expect(pair?.root.children?.at(-1)).toMatchObject({ left: 1, top: 2, w: 3, h: 4 });
    expect(home?.root.children).toEqual([]);
    expect(doc.pages[0]?.screens[0]?.root.children).toHaveLength(1);
  });
});

describe("note words and order", () => {
  test("words are trimmed, control characters dropped, long ones cut", () => {
    expect(cleanWords("  Hi\u0007 there\n\n\n\nMira  ")).toBe("Hi  there\n\nMira");
    expect([...cleanWords("x".repeat(3000))]).toHaveLength(2000);
  });

  test("open notes come first, each group by number", () => {
    const notes = [note(3), note(1, { resolved: { by: person, at: 1 } }), note(2)];
    expect(filtered(notes, "open").map((n) => n.n)).toEqual([2, 3]);
    expect(filtered(notes, "resolved").map((n) => n.n)).toEqual([1]);
    expect(nextNumber(notes)).toBe(4);
    expect(nextNumber([])).toBe(1);
  });

  test("a screen's pins are its own state's: Default's stay on Default", () => {
    const notes = [
      note(1),
      note(2, { where: { screen: "pair", mode: "light", version: 1, from: "board" } }),
    ];
    expect(notesAt(notes, "pair", "failed").map((n) => n.n)).toEqual([1]);
    expect(notesAt(notes, "pair").map((n) => n.n)).toEqual([2]);
    expect(notesAt(notes, "pair", "default").map((n) => n.n)).toEqual([2]);
  });

  test("reply, resolve and reopen give new notes and leave the old one", () => {
    const first = note(1);
    const replied = withReply(first, { words: "On it", by: mira, at: 5 });
    expect(first.replies).toEqual([]);
    expect(replied.replies).toHaveLength(1);
    const done = resolvedBy(replied, person, 6);
    expect(done.resolved).toEqual({ by: person, at: 6 });
    expect(reopened(done).resolved).toBeUndefined();
  });

  test("keeping the named fix resolves only the open notes that named it", () => {
    const notes = [note(1, { fix: "p1" }), note(2, { fix: "p2" }), note(3)];
    const kept = keptFix(notes, "p1", person, 9);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.resolved).toEqual({ by: person, at: 9, kept: true });
  });

  test("samples read as set: sample, the state's over the screen's", () => {
    expect(sampleWords({ plants: "many", rooms: "one" }, { plants: "none" })).toBe(
      "plants: none, rooms: one",
    );
    expect(sampleWords(undefined, undefined)).toBeUndefined();
  });

  test("a stored note that lost its shape doesn't read", () => {
    expect(readNote(note(1))).toBeDefined();
    expect(readNote({ ...note(1), box: { x: -1, y: 0, w: 1, h: 1 } })).toBeUndefined();
    expect(readNote({ n: 1 })).toBeUndefined();
    expect(readNote(null)).toBeUndefined();
  });
});

describe("what an agent reads", () => {
  const ctx = { doc, waiting: new Set(["p1"]), ownProposal: "p1" };

  test("where reads by names, with the path played", () => {
    const played = note(1, {
      where: {
        screen: "pair",
        state: "failed",
        mode: "dark",
        width: 768,
        sample: "plants: many",
        step: [{ screen: "home" }, { screen: "pair" }, { screen: "pair", state: "failed" }],
        version: 3,
        from: "play",
      },
    });
    expect(whereLine(doc, played)).toBe(
      "Pairing › Failed · dark · 768 px · plants: many · played Home → Pairing → Pairing › Failed",
    );
  });

  test("counts first, open notes only, then a note in full", () => {
    const notes = [
      note(1, { resolved: { by: person, at: 1 } }),
      note(2, { layer: "retry", replies: [{ words: "Fixed", by: mira, at: 3 }], fix: "p1" }),
    ];
    const list = feedbackAnswer(notes, ctx);
    expect(list).toMatchObject({ open: 1, resolved: 1 });
    expect(list.notes).toHaveLength(1);
    expect(list.notes[0]).toMatchObject({
      note: 2,
      on: "layer retry",
      replies: 1,
      last: "Mira: Fixed",
      fix: "your waiting proposal",
    });
    const one = noteAnswer(notes[1] as Note, ctx);
    expect(one).toMatchObject({ note: 2, by: "person", replies: [{ by: "Mira", words: "Fixed" }] });
    expect(one).not.toHaveProperty("gone");
    expect(noteAnswer(note(4, { layer: "gone-layer" }), ctx)).toMatchObject({
      gone: "that layer isn't there any more",
      on: "layer gone-layer",
    });
    expect(noteAnswer(note(5), ctx).on).toBe("region 10,20 100×40");
    // A layer only Failed adds is there for a note on Failed, and gone for one on Default.
    expect(noteAnswer(note(6, { layer: "error" }), ctx)).not.toHaveProperty("gone");
    const onDefault = note(7, {
      layer: "error",
      where: { screen: "pair", mode: "dark", version: 3, from: "board" },
    });
    expect(noteAnswer(onDefault, ctx)).toHaveProperty("gone");
  });

  test("a fix whose proposal was discarded says so", () => {
    const list = feedbackAnswer([note(1, { fix: "gone" })], ctx);
    expect(list.notes[0]).toMatchObject({ fix: "the named fix was discarded" });
  });

  test("with nothing open it points at the resolved ones", () => {
    const list = feedbackAnswer([note(1, { resolved: { by: person, at: 1 } })], ctx);
    expect(list.notes).toEqual([]);
    expect(list).toMatchObject({ note: "No open notes; show: resolved lists the rest." });
  });

  test("a long list pages inside the answer budget", () => {
    const long = Array.from({ length: 400 }, (_, i) => note(i + 1, { words: "w".repeat(280) }));
    const first = feedbackAnswer(long, ctx) as { notes: unknown[]; more?: string; cursor?: number };
    expect(first.notes.length).toBeLessThan(400);
    expect(first.cursor).toBe(first.notes.length);
    expect(first.more).toContain(`cursor ${first.cursor}`);
    const second = feedbackAnswer(long, ctx, "open", first.cursor);
    expect(second.notes[0]).toMatchObject({ note: first.notes.length + 1 });
  });
});
