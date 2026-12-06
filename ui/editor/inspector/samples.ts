// The screen panel's sample data rows and the ops a pick makes, kept pure so tests reach them.
import { picksFor, sampleOf, screenSets } from "../../../src/model/data.js";
import type { Op } from "../../../src/model/edit.js";
import type { DesignFile, Screen } from "../../../src/model/types.js";

export type SampleRow = {
  readonly set: string;
  readonly label: string;
  /** The sample shown here. */
  readonly value: string;
  readonly options: readonly { value: string; label: string; description: string }[];
  /** The state picks its own sample. */
  readonly own: boolean;
};

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const rowsWord = (count: number) =>
  count === 0 ? "No rows" : count === 1 ? "1 row" : `${count} rows`;
const inState = (state: string | undefined): state is string =>
  state !== undefined && state !== "default";

/** One row per data set the screen repeats over, in the order they appear. */
export function sampleRows(doc: DesignFile, screen: Screen, state?: string): SampleRow[] {
  const shown = picksFor(screen, state);
  const stateData = inState(state) ? screen.states?.find((s) => s.id === state)?.data : undefined;
  return screenSets(doc, screen).flatMap((set) => {
    const samples = doc.data?.[set];
    if (!samples) return [];
    return [
      {
        set,
        label: capital(set),
        value: sampleOf(doc, set, shown) ?? "",
        options: Object.entries(samples).map(([name, rows]) => ({
          value: name,
          label: capital(name),
          description: rowsWord(rows.length),
        })),
        own: stateData?.[set] !== undefined,
      },
    ];
  });
}

/** Show `sample` of `set`: the screen's pick in Default; in a state, its own unless it matches. */
export function pickOps(
  doc: DesignFile,
  screen: Screen,
  state: string | undefined,
  set: string,
  sample: string,
): Op[] {
  if (!inState(state)) return [{ op: "screen", id: screen.id, data: { [set]: sample } }];
  const same = sample === sampleOf(doc, set, picksFor(screen));
  return [{ op: "state", screen: screen.id, id: state, data: { [set]: same ? null : sample } }];
}
