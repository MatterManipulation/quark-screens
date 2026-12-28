// Long work in short steps. A file with hundreds of Versions takes most of a minute to
// gather and pack; done in one go, Screens answers nobody meanwhile, and Matter ends a
// quark that stays silent.
import * as Effect from "effect/Effect";

/** Work that stops at each `yield`, where something else may run, and returns its answer. */
export type Steps<A> = Generator<undefined, A>;

/** `steps` to the end in one go: for work known to be short. */
export function atOnce<A>(steps: Steps<A>): A {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** `steps` to the end, each run by `run`, with everyone else's turn between two of them. */
export const inTurns = <A, E>(
  steps: Steps<A>,
  run: (step: () => IteratorResult<undefined, A>) => Effect.Effect<IteratorResult<undefined, A>, E>,
): Effect.Effect<A, E> =>
  Effect.gen(function* () {
    for (;;) {
      const step = yield* run(() => steps.next());
      if (step.done) return step.value;
      yield* Effect.yieldNow;
    }
  });
