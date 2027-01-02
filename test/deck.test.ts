// Pure review-deck state reducer and helpers, tested without a window.
import { describe, expect, test } from "vitest";
import type { CardWire } from "../src/service.js";
import {
  bringsSummary,
  clampCropRect,
  copyableFeedback,
  deckReducer,
  defaultSideFor,
  doneFooterCopy,
  doneSummary,
  fitsSideBySide,
  initialDeckState,
  orderedAnswers,
  shouldKeepDone,
  tellFailedCopy,
  validateAnswer,
  verdictLabel,
} from "../ui/deck/state.js";
import { clearDeck, deckKeyOf, dispatchDeck, getDeckSnapshot, syncDeck } from "../ui/deck/store.js";
import { cardDraft, draftAt, writeDraft } from "../ui/drafts.js";

const cards: readonly CardWire[] = [
  {
    id: "screen:home",
    kind: "screen",
    change: "changed",
    title: "Amber edge on waiting cards",
    look: "Look at the thin line around the card.",
    screen: "home",
    brings: [],
    parts: [],
  },
  {
    id: "screen:ask",
    kind: "screen",
    change: "added",
    title: "Ask card inside a chat",
    look: "Check spacing above the composer.",
    screen: "ask",
    brings: ["color.asks-edge"],
    parts: [],
  },
  {
    id: "rest",
    kind: "rest",
    change: "changed",
    title: "Tokens and links",
    look: "Updated link routes.",
    brings: [],
    parts: ["token:color.asks-edge"],
  },
];

describe("deck reducer", () => {
  test("steps forward and back without answering, clamped at ends", () => {
    let state = initialDeckState("pr1/1", cards);
    expect(state.index).toBe(0);

    state = deckReducer(state, { type: "step", delta: -1, count: cards.length });
    expect(state.index).toBe(0);

    state = deckReducer(state, { type: "step", delta: 1, count: cards.length });
    expect(state.index).toBe(1);
    expect(Object.keys(state.answers)).toEqual([]);

    state = deckReducer(state, { type: "step", delta: 1, count: cards.length });
    expect(state.index).toBe(2);
    state = deckReducer(state, { type: "step", delta: 1, count: cards.length });
    expect(state.index).toBe(2);

    state = deckReducer(state, { type: "step", delta: -1, count: cards.length });
    expect(state.index).toBe(1);
  });

  test("answering records verdict and comment, advances until the last card, and supports skipping", () => {
    let state = initialDeckState("pr1/1", cards);
    state = deckReducer(state, {
      type: "answer",
      card: "screen:home",
      verdict: "keep",
      words: "Looks sharp",
      count: cards.length,
    });
    expect(state.index).toBe(1);
    expect(state.answers["screen:home"]).toEqual({
      card: "screen:home",
      verdict: "keep",
      words: "Looks sharp",
    });

    // Skip card 1 without answering and answer card 2 (last card).
    state = deckReducer(state, { type: "step", delta: 1, count: cards.length });
    expect(state.index).toBe(2);
    const final = { card: "rest", verdict: "drop" as const, words: "Leave tokens alone" };
    state = deckReducer(state, { type: "answer", ...final, count: cards.length });
    expect(state.index).toBe(2);

    expect(orderedAnswers(cards, state.answers)).toEqual([
      { card: "screen:home", verdict: "keep", words: "Looks sharp" },
      { card: "rest", verdict: "drop", words: "Leave tokens alone" },
    ]);
  });

  test("sync resets when the proposal revision moves and preserves initialCard", () => {
    let state = initialDeckState("pr1/1", cards, "screen:ask");
    expect(state.index).toBe(1);
    state = deckReducer(state, {
      type: "answer",
      card: "screen:ask",
      verdict: "keep",
      count: cards.length,
    });
    state = deckReducer(state, { type: "sync", key: "pr1/2", cards });
    expect(state.key).toBe("pr1/2");
    expect(state.index).toBe(0);
    expect(state.answers).toEqual({});
  });

  test("Almost refuses empty or whitespace-only comments; Keep and Not this allow optional comments", () => {
    expect(validateAnswer("almost", "")).toEqual({ ok: false, reason: "empty_almost" });
    expect(validateAnswer("almost", "   \n\t ")).toEqual({ ok: false, reason: "empty_almost" });
    expect(validateAnswer("almost", "  Narrower card  ")).toEqual({
      ok: true,
      words: "Narrower card",
    });
    expect(validateAnswer("keep", "")).toEqual({ ok: true });
    expect(validateAnswer("keep", "Nice")).toEqual({ ok: true, words: "Nice" });
    expect(validateAnswer("drop", "Too busy")).toEqual({ ok: true, words: "Too busy" });
  });

  test("defaultSideFor starts on Before only for removed cards", () => {
    expect(defaultSideFor({ change: "added" })).toBe("after");
    expect(defaultSideFor({ change: "changed" })).toBe("after");
    expect(defaultSideFor({ change: "removed" })).toBe("before");
  });
});

describe("Done state and crop rect helpers", () => {
  test("Done stays while the proposal is absent or still at the waiting revision, and clears on any newer offer", () => {
    const stillWaiting = { proposalId: "pr1", waiting: 3 };
    expect(shouldKeepDone(stillWaiting, undefined)).toBe(true);
    expect(shouldKeepDone(stillWaiting, { id: "pr1", rev: 3 })).toBe(true);
    expect(shouldKeepDone(stillWaiting, { id: "pr1", rev: 4 })).toBe(false);
    expect(shouldKeepDone(stillWaiting, { id: "pr2", rev: 3 })).toBe(false);

    const settledGone = { proposalId: "pr1" };
    expect(shouldKeepDone(settledGone, undefined)).toBe(true);
    expect(shouldKeepDone(settledGone, { id: "pr1", rev: 3 })).toBe(false);
    expect(shouldKeepDone(settledGone, { id: "pr2", rev: 1 })).toBe(false);
  });

  test("shared deck store keeps answers across mounts and clears them when the revision moves, never a comment", () => {
    const key = deckKeyOf("f-store", "pr1", 2);
    syncDeck("f-store", key, cards);
    dispatchDeck("f-store", key, cards, {
      type: "answer",
      card: "screen:home",
      verdict: "keep",
      words: "Looks sharp",
      count: cards.length,
    });
    const draft = cardDraft("f-store", "pr1", "screen:ask");
    writeDraft(draft, "Tighter gap");

    // Re-syncing for a second mount with initialCard moves index without dropping card 1 or drafts.
    syncDeck("f-store", key, cards, "screen:ask");
    const snap = getDeckSnapshot("f-store", key);
    expect(snap.index).toBe(1);
    expect(snap.answers["screen:home"]).toEqual({
      card: "screen:home",
      verdict: "keep",
      words: "Looks sharp",
    });
    expect(draftAt(draft)).toBe("Tighter gap");

    // Moving to a new revision clears the old entry; a comment not sent stays with its card.
    const nextKey = deckKeyOf("f-store", "pr1", 3);
    syncDeck("f-store", nextKey, cards);
    expect(getDeckSnapshot("f-store", nextKey).answers).toEqual({});
    expect(draftAt(draft)).toBe("Tighter gap");
    clearDeck("f-store");
    expect(draftAt(draft)).toBeUndefined();
  });

  test("Done summary, footer copy and copyable feedback match Decisions 7 and 8", () => {
    const done = {
      cards: cards.slice(0, 2),
      answers: [
        { card: "screen:home", verdict: "keep" as const },
        { card: "screen:ask", verdict: "almost" as const, words: "Make it narrower." },
      ],
      told: "sent" as const,
    };
    expect(doneSummary(done)).toMatchObject({
      kept: 1,
      dropped: 0,
      almost: 1,
      unanswered: 0,
      headline: "Done. Kept 1, sent 1 back.",
    });
    expect(doneFooterCopy(done)).toBe("Feedback sent. This card stays here until revised.");
    expect(copyableFeedback(done)).toBe(
      "Kept: Amber edge on waiting cards\nAlmost, sent back: Ask card inside a chat — Make it narrower.",
    );

    const failed = { ...done, told: "failed" as const };
    expect(verdictLabel("almost", "failed")).toBe("Almost");
    expect(tellFailedCopy("Sol review")).toBe(
      "Sol review could not be told. Copy your answers for it.",
    );
    expect(copyableFeedback(failed)).toBe(
      "Kept: Amber edge on waiting cards\nAlmost: Ask card inside a chat — Make it narrower.",
    );
  });

  test("fitsSideBySide enables side-by-side only for tall pictures that fit two at the single-picture scale", () => {
    // Tall phone screen (390×844) in wide stage (670×190): fits two at single scale.
    expect(fitsSideBySide({ w: 390, h: 844 }, { w: 670, h: 190 }, 1, 16)).toBe(true);
    // Tall phone screen in narrow tall stage (240×400): two would shrink, stays single.
    expect(fitsSideBySide({ w: 390, h: 844 }, { w: 240, h: 400 }, 1, 16)).toBe(false);
    // Wide desktop screen (1440×900) stays single even in a huge stage.
    expect(fitsSideBySide({ w: 1440, h: 900 }, { w: 4000, h: 1000 }, 1, 16)).toBe(false);
  });

  test("bringsSummary formats singular and plural parts count", () => {
    expect(bringsSummary(1)).toBe("1 part");
    expect(bringsSummary(5)).toBe("5 parts");
  });

  test("clampCropRect adds breathing room without spilling past the screen bounds", () => {
    expect(clampCropRect({ x: 10, y: 10, w: 200, h: 100 }, 390, 844)).toEqual({
      x: 0,
      y: 0,
      w: 226,
      h: 126,
    });
    expect(clampCropRect({ x: 100, y: 200, w: 180, h: 120 }, 390, 844)).toEqual({
      x: 84,
      y: 184,
      w: 212,
      h: 152,
    });
  });
});
