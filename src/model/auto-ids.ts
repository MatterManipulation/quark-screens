// IDs for layers an agent leaves unnamed: readable (from their words), unique in the
// screen, and remembered so a problem can name such a layer by its words.
import { normalizeNode, type Problem } from "./validate.js";

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "layer"
  );
}

/** What a layer the agent left unnamed says, so a problem can name it by its words. */
function wordsOf(node: Record<string, unknown>): string {
  if (typeof node.name === "string") return `the layer named "${node.name}"`;
  if (typeof node.text === "string") return `the text "${[...node.text].slice(0, 40).join("")}"`;
  if (typeof node.icon === "string") return `the ${node.icon} icon`;
  return `an unnamed ${String(node.type ?? "layer")}`;
}

/** Generated IDs in a batch, by `screen/id`, with the words that name each layer. */
export type MadeIds = Map<string, string>;

function explicitIds(raw: unknown, into: Set<string>) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
  const node = raw as Record<string, unknown>;
  if (typeof node.id === "string" && node.id) into.add(node.id);
  if (Array.isArray(node.children)) for (const child of node.children) explicitIds(child, into);
}

/** Give layers without an ID a readable one (from their text or type), unique in the screen:
 * clear of `taken` and of every ID the new layers name themselves, wherever they sit. */
export function withIds(
  value: unknown,
  taken: ReadonlySet<string>,
  made?: { readonly ids: MadeIds; readonly screen: string },
): unknown {
  const normal = normalizeNode(value);
  const used = new Set(taken);
  explicitIds(normal, used);
  const visit = (raw: unknown): unknown => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
    const node = raw as Record<string, unknown>;
    let id = node.id;
    if (typeof id !== "string" || !id) {
      const stem = slug(
        typeof node.name === "string"
          ? node.name
          : typeof node.text === "string"
            ? node.text
            : typeof node.icon === "string"
              ? `${node.icon}-icon`
              : String(node.type ?? "layer"),
      );
      let fresh = stem;
      for (let n = 2; used.has(fresh); n++) fresh = `${stem}-${n}`;
      id = fresh;
      used.add(fresh);
      made?.ids.set(`${made.screen}/${fresh}`, wordsOf(node));
    }
    const children = Array.isArray(node.children) ? node.children.map(visit) : undefined;
    return { ...node, id, ...(children && { children }) };
  };
  return visit(normal);
}

/** A problem at a layer whose ID was generated says which layer it is, by its words. */
export function namedByWords(problem: Problem, made: MadeIds): Problem {
  const parts = problem.at.split("/");
  if (parts[0] !== "screens" || parts.length < 3) return problem;
  for (let index = parts.length - 1; index >= 2; index--) {
    const words = made.get(`${parts[1]}/${parts[index]}`);
    if (words) return { ...problem, message: `${problem.message} (${parts[index]} is ${words})` };
  }
  return problem;
}
