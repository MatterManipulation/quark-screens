// Pure state, reducer and copy helpers for the review deck.
// Tested without a window so navigation, answers, validation, clashes and Done copy hold everywhere.
import type { Parts } from "../../src/model/parts.js";
import type { CardAnswer, CardWire } from "../../src/service.js";

export type DeckSide = "before" | "after";

export type DeckAnswerMap = Readonly<Record<string, CardAnswer>>;

export type DeckState = {
  /** `${proposal.id}/${proposal.rev}` this review belongs to. */
  readonly key: string;
  readonly index: number;
  readonly answers: DeckAnswerMap;
  readonly sideByCard: Readonly<Record<string, DeckSide>>;
};

export type DeckAction =
  | {
      readonly type: "sync";
      readonly key: string;
      readonly cards: readonly CardWire[];
      readonly initialCard?: string;
    }
  | { readonly type: "step"; readonly delta: -1 | 1; readonly count: number }
  | { readonly type: "jump"; readonly index: number; readonly count: number }
  | { readonly type: "side"; readonly card: string; readonly side: DeckSide }
  | {
      readonly type: "answer";
      readonly card: string;
      readonly verdict: CardAnswer["verdict"];
      readonly words?: string;
      readonly count: number;
    };

export type DeckDone = {
  readonly proposalId: string;
  /** The waiting change's revision once the answer settled; absent when the change is gone. */
  readonly waiting?: number;
  readonly rev: number;
  /** The file's design just before the answers. */
  readonly before: Parts;
  readonly by: string;
  readonly cards: readonly CardWire[];
  readonly answers: readonly CardAnswer[];
  readonly told: "sent" | "failed";
  readonly why?: string;
};

export type CropRect = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

/** Default side for a card: After normally, Before for a removed screen/component so it is visible. */
export function defaultSideFor(card: Pick<CardWire, "change">): DeckSide {
  return card.change === "removed" ? "before" : "after";
}

function initialIndex(cards: readonly CardWire[], initialCard?: string): number {
  if (!initialCard) return 0;
  const found = cards.findIndex((card) => card.id === initialCard);
  return Math.max(found, 0);
}

export function initialDeckState(
  key: string,
  cards: readonly CardWire[],
  initialCard?: string,
): DeckState {
  return {
    key,
    index: initialIndex(cards, initialCard),
    answers: {},
    sideByCard: {},
  };
}

export function deckReducer(state: DeckState, action: DeckAction): DeckState {
  switch (action.type) {
    case "sync": {
      if (state.key === action.key) {
        const clamped =
          action.cards.length === 0 ? 0 : Math.min(state.index, action.cards.length - 1);
        return clamped === state.index ? state : { ...state, index: clamped };
      }
      return initialDeckState(action.key, action.cards, action.initialCard);
    }
    case "step": {
      if (action.count <= 0) return state;
      const next = Math.max(0, Math.min(action.count - 1, state.index + action.delta));
      return next === state.index ? state : { ...state, index: next };
    }
    case "jump": {
      if (action.count <= 0) return state;
      const next = Math.max(0, Math.min(action.count - 1, action.index));
      return next === state.index ? state : { ...state, index: next };
    }
    case "side": {
      if (state.sideByCard[action.card] === action.side) return state;
      return {
        ...state,
        sideByCard: { ...state.sideByCard, [action.card]: action.side },
      };
    }
    case "answer": {
      const entry: CardAnswer = {
        card: action.card,
        verdict: action.verdict,
        ...(action.words !== undefined && { words: action.words }),
      };
      const answers: DeckAnswerMap = { ...state.answers, [action.card]: entry };
      const nextIndex =
        action.count > 0 && state.index < action.count - 1 ? state.index + 1 : state.index;
      return {
        ...state,
        index: nextIndex,
        answers,
      };
    }
  }
}

/** Validate a verdict + raw comment: Almost requires words; comment travels with any verdict. */
export function validateAnswer(
  verdict: CardAnswer["verdict"],
  rawWords: string,
):
  | { readonly ok: true; readonly words?: string }
  | { readonly ok: false; readonly reason: "empty_almost" } {
  const words = rawWords.trim();
  if (verdict === "almost" && !words) return { ok: false, reason: "empty_almost" };
  return words ? { ok: true, words } : { ok: true };
}

/** Collect answered cards in the deck's card order, applying an optional final answer inline. */
export function orderedAnswers(
  cards: readonly CardWire[],
  answers: DeckAnswerMap,
  latest?: CardAnswer,
): readonly CardAnswer[] {
  const merged = latest ? { ...answers, [latest.card]: latest } : answers;
  const out: CardAnswer[] = [];
  for (const card of cards) {
    const answer = merged[card.id];
    if (answer) out.push(answer);
  }
  return out;
}

/** Whether Done stays shown for the proposal now in `open.proposals[0]`. */
export function shouldKeepDone(
  done: Pick<DeckDone, "proposalId" | "waiting"> | undefined,
  proposal: { readonly id: string; readonly rev: number } | undefined,
): boolean {
  if (!done) return false;
  if (!proposal) return true;
  return (
    done.waiting !== undefined && proposal.id === done.proposalId && proposal.rev === done.waiting
  );
}

export type DoneCounts = {
  readonly kept: number;
  readonly dropped: number;
  readonly almost: number;
  readonly unanswered: number;
  readonly hasComments: boolean;
  readonly headline: string;
};

export function doneSummary(
  done: Pick<DeckDone, "cards" | "answers"> & { readonly told?: DeckDone["told"] },
): DoneCounts {
  let kept = 0;
  let dropped = 0;
  let almost = 0;
  let hasComments = false;
  for (const answer of done.answers) {
    if (answer.verdict === "keep") kept += 1;
    else if (answer.verdict === "drop") dropped += 1;
    else almost += 1;
    if (answer.words) hasComments = true;
  }
  const unanswered = Math.max(0, done.cards.length - done.answers.length);
  const parts: string[] = [];
  if (kept > 0) parts.push(`kept ${kept}`);
  if (dropped > 0) parts.push(`dropped ${dropped}`);
  if (almost > 0) parts.push(done.told === "failed" ? `${almost} almost` : `sent ${almost} back`);
  const first = parts[0];
  const summary =
    first !== undefined
      ? `${first.charAt(0).toUpperCase()}${first.slice(1)}${parts.length > 1 ? `, ${parts.slice(1).join(", ")}` : ""}.`
      : "";
  return {
    kept,
    dropped,
    almost,
    unanswered,
    hasComments,
    headline: summary ? `Done. ${summary}` : "Done.",
  };
}

/** Plain status line at the foot of the Done card (Decision 8). */
export function doneFooterCopy(done: Pick<DeckDone, "cards" | "answers" | "told">): string {
  const counts = doneSummary(done);
  if (done.told === "failed") {
    return counts.almost > 0 || counts.unanswered > 0
      ? "This card stays here until revised."
      : counts.kept > 0
        ? "Kept in the file."
        : "Change discarded.";
  }
  if (counts.almost > 0 || counts.unanswered > 0) {
    return "Feedback sent. This card stays here until revised.";
  }
  if (counts.hasComments) return "Feedback sent.";
  if (counts.kept > 0) return "Kept in the file.";
  return "Change discarded.";
}

const verdictWords: Readonly<Record<CardAnswer["verdict"], string>> = {
  keep: "Kept",
  almost: "Almost, sent back",
  drop: "Not this",
};

export function verdictLabel(verdict: CardAnswer["verdict"], told?: DeckDone["told"]): string {
  if (verdict === "almost" && told === "failed") return "Almost";
  return verdictWords[verdict];
}

/** Plain line in the person's words when telling the offering agent failed. */
export function tellFailedCopy(by: string): string {
  return `${by || "The agent"} could not be told. Copy your answers for it.`;
}

/** Plain text for the person to copy when telling the agent failed (Decision 7). */
export function copyableFeedback(
  done: Pick<DeckDone, "cards" | "answers"> & { readonly told?: DeckDone["told"] },
): string {
  const titleById = new Map(done.cards.map((card) => [card.id, card.title]));
  return done.answers
    .map((answer) => {
      const title = titleById.get(answer.card) ?? answer.card;
      const head = `${verdictLabel(answer.verdict, done.told)}: ${title}`;
      return answer.words ? `${head} — ${answer.words}` : head;
    })
    .join("\n");
}

/** Quiet summary for the parts a card brings along in the wide bar layout. */
export function bringsSummary(count: number): string {
  return count === 1 ? "1 part" : `${count} parts`;
}

/**
 * Pad a layer's measured rectangle for breathing room and clamp it inside the screen.
 * Used once on After and reused unchanged for Before so both sides align pixel for pixel.
 */
export function clampCropRect(rect: CropRect, screenW: number, screenH: number): CropRect {
  if (screenW <= 0 || screenH <= 0 || rect.w <= 0 || rect.h <= 0) {
    return { x: 0, y: 0, w: Math.max(1, screenW), h: Math.max(1, screenH) };
  }
  const pad = Math.max(16, Math.round(Math.min(rect.w, rect.h) * 0.12));
  const x = Math.max(0, rect.x - pad);
  const y = Math.max(0, rect.y - pad);
  const right = Math.min(screenW, rect.x + rect.w + pad);
  const bottom = Math.min(screenH, rect.y + rect.h + pad);
  return {
    x,
    y,
    w: Math.max(1, right - x),
    h: Math.max(1, bottom - y),
  };
}

/**
 * Whether a tall picture (`crop.h > crop.w`) fits Before and After side by side inside `room`
 * at the exact same scale a single picture would get.
 */
export function fitsSideBySide(
  crop: Pick<CropRect, "w" | "h">,
  room: { readonly w: number; readonly h: number },
  maxFit: number,
  gap: number,
): boolean {
  if (crop.h <= crop.w || room.w <= 0 || room.h <= 0 || crop.w <= 0 || crop.h <= 0) return false;
  const singleScale = Math.min(room.w / crop.w, room.h / crop.h, maxFit);
  if (singleScale <= 0) return false;
  return crop.w * singleScale * 2 + gap <= room.w;
}
