// Recording a journey in Try it: every move the person makes, then where it landed, from
// where recording (or playing) began. Pure: the player keeps the path beside its state.
import { journeyId, stepName } from "./journeys.js";
import { isFinished, type PlayState } from "./play.js";
import type { Step } from "./routes.js";
import {
  type DesignFile,
  type Expectation,
  type Journey,
  type JourneyStep,
  limits,
} from "./types.js";

export type Path = { readonly from: Step; readonly steps: readonly JourneyStep[] };

export const pathFrom = (step: Step): Path => ({ from: step, steps: [] });

const arrived = (file: DesignFile, state: PlayState, picked?: number): Expectation => ({
  screen: state.step.screen,
  ...(state.step.state && state.step.state !== "default" && { state: state.step.state }),
  ...(isFinished(file, state, picked) && { finished: true as const }),
});

/** The path with one more move. A move that changed nothing isn't part of it; typing into the
 * same field again keeps only the latest words. `picked` is the width played at. */
export function extendPath(
  path: Path,
  action: Exclude<JourneyStep, { readonly expect: Expectation }>,
  before: PlayState,
  after: PlayState,
  file: DesignFile,
  picked?: number,
): Path {
  if (after === before) return path;
  if ("type" in action) {
    const last = path.steps.at(-1);
    const same = last && "type" in last && last.into === action.into;
    const steps = same ? [...path.steps.slice(0, -1), action] : [...path.steps, action];
    return steps.length > limits.journeySteps ? path : { ...path, steps };
  }
  const steps = [...path.steps, action, { expect: arrived(file, after, picked) }];
  return steps.length > limits.journeySteps ? path : { ...path, steps };
}

/** Whether the path did anything worth keeping. */
export const hasMoves = (path: Path): boolean => path.steps.some((step) => !("expect" in step));

/** A first name for a recorded path: where it began and where it ended. */
export function suggestName(file: DesignFile, path: Path): string {
  const last = [...path.steps].reverse().find((step) => "expect" in step);
  const end = last && "expect" in last ? last.expect : undefined;
  const from = stepName(file, path.from);
  if (!end) return from;
  const to = stepName(file, end);
  return [...(to === from ? `${from} and back` : `${from} to ${to}`)]
    .slice(0, limits.name)
    .join("");
}

/** The journey a path becomes under a name, with an ID no other journey has. */
export function journeyOf(file: DesignFile, path: Path, name: string): Journey {
  const clean = [...name.trim()].slice(0, limits.name).join("");
  return {
    id: journeyId(
      clean,
      (file.journeys ?? []).map((item) => item.id),
    ),
    name: clean,
    from: path.from,
    steps: path.steps,
  };
}
