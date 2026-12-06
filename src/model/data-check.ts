// What makes sample data invalid structure: a bad data set, a pick of a sample that isn't
// there, a repeat over a set the file lacks, or {data.name} where no row can fill it.
import { drawnTree } from "./components.js";
import { boundFields, isBindable } from "./data.js";
import { type DataSet, type DesignFile, limits, type Node, type Picks } from "./types.js";
import { idPattern, type Problem } from "./validate.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const maxDataBytes = 512 * 1024;

/** What is wrong with one data set's samples, or undefined. */
export function dataSetProblem(samples: unknown): string | undefined {
  if (!record(samples))
    return 'give samples by name: { "none": [], "many": [{ "name": "Fern" }] }.';
  const names = Object.keys(samples);
  if (!names.length || names.length > limits.samples) return `give 1 to ${limits.samples} samples.`;
  for (const [name, rows] of Object.entries(samples)) {
    if (!idPattern.test(name)) return `${name}: name samples with letters, digits, - or _.`;
    if (!Array.isArray(rows) || rows.length > limits.rows)
      return `${name}: give a list of up to ${limits.rows} rows.`;
    for (const [index, row] of rows.entries()) {
      const at = `${name}[${index}]`;
      if (!record(row)) return `${at}: each row is a flat object of text, numbers and true/false.`;
      const keys = Object.keys(row);
      if (keys.length > limits.rowFields) return `${at}: up to ${limits.rowFields} fields a row.`;
      for (const [key, value] of Object.entries(row)) {
        if (!idPattern.test(key)) return `${at}.${key}: name fields with letters, digits, - or _.`;
        const ok =
          (typeof value === "string" && [...value].length <= limits.text) ||
          (typeof value === "number" && Number.isFinite(value)) ||
          typeof value === "boolean";
        if (!ok) return `${at}.${key}: give text (up to ${limits.text}), a number or true/false.`;
      }
    }
  }
}

/** Every field any row of a set has. */
const fieldsOf = (set: DataSet) =>
  new Set(Object.values(set).flatMap((rows) => rows.flatMap((row) => Object.keys(row))));

function picksProblem(file: DesignFile, picks: unknown): string | undefined {
  if (picks === undefined) return;
  if (!record(picks)) return 'data: give a sample per data set, like { "plants": "many" }.';
  for (const [set, sample] of Object.entries(picks as Picks)) {
    const samples = file.data?.[set];
    if (!samples) return `data: there's no data set ${set}. Add it with op "data".`;
    if (typeof sample !== "string" || !Object.hasOwn(samples, sample))
      return `data: ${set} has no sample ${String(sample)} (${Object.keys(samples).join(", ")}).`;
  }
}

/** Repeats and bindings in one drawn tree. */
function treeProblems(file: DesignFile, tree: Node): string[] {
  const problems: string[] = [];
  const walk = (node: Node, row: DataSet | undefined, inRepeat: boolean) => {
    for (const field of Object.keys(node)) {
      const names = boundFields(node[field as keyof Node]);
      if (!names.length) continue;
      if (!isBindable(field)) continue;
      if (!row) {
        problems.push(
          `${node.id}: ${field} binds {data.${names[0]}} outside a repeat; put it in the first layer of a frame with repeat.`,
        );
        continue;
      }
      const known = fieldsOf(row);
      const missing = names.find((name) => known.size > 0 && !known.has(name));
      if (missing)
        problems.push(
          `${node.id}: no row has ${missing}; its fields are ${[...known].slice(0, 12).join(", ")}.`,
        );
    }
    const set = node.repeat;
    if (typeof set === "string") {
      if (inRepeat) problems.push(`${node.id}: a repeat can't sit inside another repeat.`);
      const found = file.data?.[set];
      if (!found)
        problems.push(`${node.id}: repeat names data set ${set}, which isn't in the file.`);
      const [template, ...others] = node.children ?? [];
      if (template) walk(template, found, true);
      for (const other of others) walk(other, row, inRepeat);
      return;
    }
    for (const child of node.children ?? []) walk(child, row, inRepeat);
  };
  walk(tree, undefined, false);
  return problems;
}

/** Problems with the file's data sets, the screens' picks, repeats and bindings. */
export function dataProblems(file: DesignFile): Problem[] {
  const problems: Problem[] = [];
  const data: unknown = file.data;
  if (data !== undefined) {
    if (!record(data) || Object.keys(data).length > limits.dataSets)
      return [{ at: "data", message: `data: give up to ${limits.dataSets} data sets by name.` }];
    let rows = 0;
    for (const [name, samples] of Object.entries(data)) {
      const problem = idPattern.test(name)
        ? dataSetProblem(samples)
        : "name data sets with letters, digits, - or _.";
      if (problem) problems.push({ at: `data/${name}`, message: `${name}: ${problem}` });
      else rows += Object.values(samples as DataSet).reduce((sum, list) => sum + list.length, 0);
    }
    if (rows > limits.allRows)
      problems.push({ at: "data", message: `A file holds up to ${limits.allRows} rows of data.` });
    if (JSON.stringify(data).length > maxDataBytes)
      problems.push({ at: "data", message: "Sample data is over 512 KB; keep samples short." });
    if (problems.length) return problems;
  }
  for (const screen of file.pages.flatMap((page) => page.screens)) {
    const at = `screens/${screen.id}`;
    const own = picksProblem(file, screen.data);
    if (own) problems.push({ at, message: own });
    const seen = new Set<string>();
    for (const state of [undefined, ...(screen.states ?? [])]) {
      const where = state ? `${at}/${state.id}` : at;
      const picked = state && picksProblem(file, state.data);
      if (picked) problems.push({ at: where, message: picked });
      for (const message of treeProblems(file, drawnTree(file, screen, state?.id)))
        if (!seen.has(message)) {
          seen.add(message);
          problems.push({ at: where, message });
        }
    }
    if (problems.length >= 8) break;
  }
  return problems;
}
