// The window's acts on a whole file, for an agent: Rename…, Duplicate and Restore through
// `file`, and Delete through `delete`, which the person answers on a card each time. Both
// call the window's own handlers, so the window and an agent make the same change.
import { callLine, type Handlers, Person } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { TRASH_DAYS } from "../archive/keep.js";
import { ActRefused, type Design } from "../service.js";
import type { Core } from "./core.js";
import type { libraryFiles } from "./files.js";
import { type InputOf, json, oneLine } from "./shared.js";
import { type DeleteFacts, deleteFacts, type libraryTrash } from "./trash.js";

type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;
type WindowActs = {
  readonly files: ReturnType<typeof libraryFiles>;
  readonly trash: ReturnType<typeof libraryTrash>;
};

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
const listed = (names: readonly string[]) =>
  names.length < 3
    ? names.join(" and ")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** A waiting change as the window's bar names it: its note, or its options. */
const changeName = ({ by, options, note }: DeleteFacts["waiting"][number]) =>
  options.length
    ? `${by}'s ${options.length === 1 ? "option" : "options"} ${listed(options.map((name) => `"${name}"`))}`
    : `${by}'s change "${note}"`;

/** The card the person answers before a file moves to Deleted. */
export function deleteCard(facts: DeleteFacts): Parameters<typeof Person.confirm>[0] {
  const { title, screens, waiting, linkedBy } = facts;
  const one = waiting.length === 1 && (waiting[0]?.options.length ?? 0) <= 1;
  const rows = [
    ...(waiting.length
      ? [
          {
            label: "Waiting change",
            value: `${listed(waiting.map(changeName))} ${one ? "waits" : "wait"} in it, and ${one ? "comes" : "come"} back with the file.`,
          },
        ]
      : []),
    ...(linkedBy.length
      ? [
          {
            label: "Linked as a library",
            value:
              linkedBy.length === 1
                ? `${linkedBy[0]} keeps what it uses from it, but gets no updates from it while it is in Deleted.`
                : `${listed(linkedBy)} keep what they use from it, but get no updates from it while it is in Deleted.`,
          },
        ]
      : []),
  ];
  return {
    title: `Delete ${title}?`,
    summary: `${title} holds ${plural(screens, "screen")}. It moves to Deleted, where you can restore it for ${TRASH_DAYS} days.`,
    ...(rows.length && { rows }),
    confirmLabel: "Delete",
    danger: true,
  };
}

export function designFileActs(core: Core, window: WindowActs) {
  const { library, resolve, titled, inDeleted } = core;
  return {
    file: Effect.fn(function* ({ file, act, title }: DesignIn<"file">) {
      if (act === "restore") {
        const found = inDeleted(file);
        if (!found || !("row" in found))
          return yield* new ActRefused({
            reason: found
              ? `${found.shared} files in Deleted are named ${file}. Give the ID of the one you mean, from list with deleted: true.`
              : `There's no file ${file} in Deleted; list with deleted: true names them.`,
          });
        const { row } = found;
        yield* window.trash.restoreFile({ file: row.id });
        return json({ did: `Restored ${row.title} from Deleted.`, file: row.id, title: row.title });
      }
      const entry = yield* resolve(file);
      const named = title === undefined ? undefined : oneLine(title, 120);
      if (named === "" || (act === "rename" && named === undefined))
        return yield* new ActRefused({ reason: "Give title: the file's new name, in words." });
      // Tools find a file by its title, so a title names one file (a rename may keep its own).
      const holders = named === undefined ? [] : titled(named);
      if (holders.some((other) => act === "duplicate" || other.row.id !== entry.row.id))
        return yield* new ActRefused({
          reason: `Another file is named ${named}. Pick another name.`,
        });
      if (act === "rename" && named !== undefined) {
        yield* window.files.rename({ file: entry.row.id, title: named });
        return json({
          did: `Renamed ${entry.row.title} to ${named}.`,
          file: entry.row.id,
          title: named,
        });
      }
      const made = yield* window.files.copy({
        file: entry.row.id,
        ...(named !== undefined && { title: named }),
      });
      const copy = library.get(made.id)?.row.title ?? "";
      return json({
        did: `Duplicated ${entry.row.title} as ${copy}.`,
        file: entry.row.id,
        title: entry.row.title,
        copy: { file: made.id, title: copy },
      });
    }),
    // The card waits outside the store's lane; `remove` takes it, and refuses a file that is
    // gone or no longer as the card showed it.
    delete: Effect.fn(function* ({ file }: DesignIn<"delete">) {
      const entry = yield* resolve(file);
      const id = entry.row.id;
      const shown = deleteFacts(core, entry);
      yield* Person.confirm(deleteCard(shown));
      yield* window.trash.remove({ file: id, shown });
      return json({
        did: `Moved ${shown.title} to Deleted.`,
        file: id,
        restore: `file with act restore brings it back within ${TRASH_DAYS} days.`,
      });
    }),
  };
}

/** The line the person approves a `file` call by. */
export const fileDescribe =
  (core: Core) =>
  ({ file, act, title }: DesignIn<"file">) => {
    if (act === "restore") {
      const found = core.inDeleted(file);
      return Effect.succeed(
        found && "row" in found ? callLine`Restore "${found.row.title}" from Deleted` : undefined,
      );
    }
    return core.resolve(file).pipe(
      Effect.map(({ row }) =>
        act === "rename"
          ? title === undefined
            ? undefined
            : callLine`Rename "${row.title}" to "${title}"`
          : title === undefined
            ? callLine`Duplicate "${row.title}"`
            : callLine`Duplicate "${row.title}" as "${title}"`,
      ),
      Effect.catch(() => Effect.succeed(undefined)),
    );
  };
