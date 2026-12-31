// What `replay` answers, and the line `try` adds: names first, then one journey's result.
import { journeyIn, replay, stepName, stepWords } from "./model/journeys.js";
import type { DesignFile, Journey } from "./model/types.js";

/** Journeys listed at most in one answer; the rest are counted. */
const listed = 40;

const resultWords = (doc: DesignFile, journey: Journey) => {
  const result = replay(doc, journey);
  return result.passed ? "passes" : `fails at step ${result.at}`;
};

/** Without a journey: each one's name, ID, steps and whether it passes now. */
export function journeyList(doc: DesignFile) {
  const all = doc.journeys ?? [];
  if (!all.length)
    return {
      journeys: "none",
      add: 'Record one in Try it, or edit with op "journey" { id, name, from, steps }; kit ops with query journey lists the steps.',
    };
  return {
    journeys: all.slice(0, listed).map((journey) => ({
      id: journey.id,
      name: journey.name,
      steps: journey.steps.length,
      now: resultWords(doc, journey),
    })),
    ...(all.length > listed && { more: `${all.length - listed} more; replay one by name.` }),
    next: "replay one by id for the failing step.",
  };
}

/** One journey run: passed, or the first failing step with what was expected and seen. */
export function replayAnswer(doc: DesignFile, journey: Journey, pictured = false) {
  const result = replay(doc, journey);
  if (result.passed) return { journey: journey.name, passed: `all ${result.steps} steps` };
  const step = result.at > 0 ? journey.steps[result.at - 1] : undefined;
  return {
    journey: journey.name,
    failed: {
      step: result.at,
      ...(step && { did: stepWords(doc, step) }),
      on: stepName(doc, result.where),
      expected: result.expected,
      saw: result.saw,
    },
    // The few steps that led there, so the failing one reads in its place.
    ...(result.at > 1 && {
      before: journey.steps
        .slice(Math.max(0, result.at - 7), result.at - 1)
        .map((item) => stepWords(doc, item)),
    }),
    ...(!pictured && { picture: "Ask with picture: true to see that step." }),
  };
}

export { journeyIn };

/** For `try`: the journeys that no longer pass, or nothing when all do. */
export function failingJourneys(doc: DesignFile) {
  const failing = (doc.journeys ?? []).flatMap((journey) => {
    const result = replay(doc, journey);
    return result.passed ? [] : [`${journey.name}: step ${result.at}`];
  });
  if (!failing.length) return undefined;
  return {
    failing: failing.slice(0, 12),
    fix: "replay one for what it expected and saw; fix the design or record it again.",
  };
}
