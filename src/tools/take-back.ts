// An agent takes back its own waiting change, or one option of it: the take_back op, alone in
// an edit. What the person already kept is in the file and stays; the rest goes as the
// window's Discard drops it. The person is told in one line, as the agent is told of their
// answers to its cards (keep.ts).
import { NOTIFICATION_LIMITS } from "@matter/sdk";
import { Call, type Handlers, Person } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { optionFor, optionNames } from "../proposals.js";
import { ChangeNotYours, type Design, EditRejected, OptionGone } from "../service.js";
import type { Core } from "./core.js";
import type { libraryKeep } from "./keep.js";
import { authorOf, type InputOf, json, oneLine } from "./shared.js";

type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;
type Discard = ReturnType<typeof libraryKeep>["discard"];

export const isTakeBack = (op: unknown) =>
  typeof op === "object" && op !== null && (op as { op?: unknown }).op === "take_back";

/** The option a take_back batch names, or the words that refuse the batch. */
export function takeBackOf(
  input: Pick<DesignIn<"edit">, "ops" | "option" | "boundary" | "story">,
): { readonly option?: string } | { readonly refused: string } {
  const { ops, option, boundary, story } = input;
  if (ops.length > 1 || option !== undefined || boundary !== undefined || story !== undefined)
    return { refused: "take_back: send it alone, with no other op, option, boundary or story." };
  const { op: _op, option: named, ...rest } = ops[0] as { op: string; option?: unknown };
  const extra = Object.keys(rest);
  if (extra.length) return { refused: `take_back: only option is read, not ${extra.join(", ")}.` };
  if (named === undefined) return {};
  if (typeof named !== "string" || !named.trim())
    return { refused: "take_back: option names one of your options." };
  return { option: named };
}

/** A notification's title: one line, cut to what Matter takes. */
function fitTitle(line: string): string {
  const points = [...oneLine(line, 1000)];
  const max = NOTIFICATION_LIMITS.titleChars;
  return points.length <= max ? points.join("") : `${points.slice(0, max - 1).join("")}…`;
}

export function makeTakeBack(core: Core, discard: Discard) {
  const { lane, resolve, ownProposal, proposals, putProposal, tookBack } = core;
  return Effect.fn(function* (input: DesignIn<"edit">) {
    const refuse = (problems: string) => new EditRejected({ step: 1, problems });
    const asked = takeBackOf(input);
    if ("refused" in asked) return yield* refuse(asked.refused);
    const entry = yield* resolve(input.file);
    const file = entry.row.id;
    const author = authorOf((yield* Call).agent);
    if (!author)
      return yield* refuse(
        "take_back: only an agent takes back its change; Discard is the person's.",
      );
    const own = ownProposal(entry, author);
    if (!own) {
      const other = proposals.get(file)?.[0];
      if (other) return yield* new ChangeNotYours({ by: other.by.name });
      return yield* refuse("take_back: you have no waiting change on this file.");
    }
    const found = optionFor(own, asked.option);
    if (found.gone || !found.option)
      return yield* new OptionGone({ option: asked.option ?? "", options: optionNames(own) });
    const taken = found.option.name;
    const rest =
      asked.option === undefined ? [] : own.options.filter((item) => item.name !== taken);
    // Set before the write, whose announce carries it to the window; put back if it fails.
    const before = tookBack.get(file);
    tookBack.set(file, {
      by: author.name,
      ...(rest.length > 0 && { option: taken }),
      at: Date.now(),
    });
    const putBack = () =>
      Effect.sync(() => (before ? tookBack.set(file, before) : tookBack.delete(file)));
    if (rest.length === 0)
      yield* discard({ file, proposal: own.id }).pipe(Effect.tapError(putBack));
    else
      yield* lane
        .withPermit(
          Effect.gen(function* () {
            // Only the change as it was read loses the option: another edit since is the agent's own.
            const now = proposals.get(file)?.find((item) => item.id === own.id);
            if (now?.rev !== own.rev)
              return yield* refuse(
                "take_back: your change moved meanwhile; outline it and try again.",
              );
            yield* putProposal(file, { ...own, rev: own.rev + 1, options: rest, at: Date.now() });
          }),
        )
        .pipe(Effect.tapError(putBack));
    const said =
      rest.length === 0
        ? `${author.name} took back its change to ${entry.row.title}.`
        : `${author.name} took back option ${taken} on ${entry.row.title}.`;
    const why = yield* Person.notify({ title: fitTitle(said) }).pipe(
      Effect.as(undefined),
      Effect.catch((failure) => Effect.succeed(failure.message)),
    );
    return json({
      rev: entry.row.rev,
      took:
        rest.length === 0
          ? `Took back your change on ${entry.row.title}; your next edits apply directly.`
          : `Took back ${taken}; still waiting: ${rest.map((item) => item.name).join(", ")}.`,
      ...(why !== undefined && { told: `The person wasn't told (${why}); say it in your reply.` }),
    });
  });
}
