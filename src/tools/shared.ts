import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";
import { assetId, assetRefusal, maxAssetBytes, sniff } from "../assets.js";
import { isIcon } from "../model/icons.js";
import { like } from "../model/like.js";
import type { DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import { StoreFailed } from "../service.js";
import type { Author, FileRow } from "../store.js";
import { maxFontBytes } from "../woff2.js";

export type Entry = { row: FileRow; doc: DesignFile };
type CallAgent =
  | { readonly id?: string; readonly kind?: string; readonly name?: string }
  | undefined;

/** A handler's input, for handlers written apart from their `implement`. */
export type InputOf<H, K extends keyof H> = H[K] extends (input: infer I) => unknown ? I : never;

// Control characters (C0 and DEL) never belong in a title.
const withoutControls = (text: string) =>
  Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? " " : ch;
  }).join("");

export function authorOf(agent: CallAgent): Author | null {
  if (!agent) return null;
  const kind = agent.kind === "quark" ? "quark" : agent.kind === "outside" ? "outside" : "matter";
  return { kind, ...(agent.id && { id: agent.id }), name: agent.name?.trim() || "Matter’s agent" };
}
/**
 * An outside agent gets a new ID with each connection, so it is known by its client's name;
 * Matter's own agents and quarks keep their ID across calls.
 */
export const sameAuthor = (a: Author, b: Author) =>
  a.kind === b.kind &&
  (a.kind === "outside" ? a.name === b.name : (a.id ?? a.name) === (b.id ?? b.name));

/** Plain JSON helpers, kept out of Effect bodies (the kit's lint). */
export function encode(value: unknown): string {
  return JSON.stringify(value);
}
function decodeJson(text: string): unknown {
  return JSON.parse(text);
}
/** A tool answer: plain JSON data (undefined fields drop out on the wire). */
export const json = <T>(value: T) => value as unknown as Schema.Json;

export const store = (action: () => unknown) =>
  Effect.try({ try: action, catch: (cause) => new StoreFailed({ cause }) });
/** A stored design, checked. What reads the same in `near`, one checked before, passed there. */
export const decodeDoc = (text: string, near?: DesignFile): DesignFile | undefined => {
  const checked = checkFile(like(near, decodeJson(text)), { icon: isIcon });
  return checked.ok ? checked.value : undefined;
};

const isWoff2Header = (bytes: Uint8Array) =>
  bytes.length >= 4 &&
  bytes[0] === 0x77 &&
  bytes[1] === 0x4f &&
  bytes[2] === 0x46 &&
  bytes[3] === 0x32;

/** A picture's bytes from base64, named by their content, or the words that refuse it. */
export function readPicture(data: string):
  | { readonly refused: string }
  | {
      readonly bytes: Buffer;
      readonly found: NonNullable<ReturnType<typeof sniff>>;
      readonly id: string;
    } {
  const bytes = Buffer.from(data, "base64");
  if (isWoff2Header(bytes) && bytes.length > maxFontBytes)
    return { refused: "Use a WOFF2 font of up to 4 MB." };
  if (!bytes.length || bytes.length > maxAssetBytes)
    return { refused: "Use a picture of up to 8 MB." };
  const found = sniff(bytes);
  if (!found) return { refused: assetRefusal };
  const stored = found.clean ? Buffer.from(found.clean) : bytes;
  return { bytes: stored, found, id: assetId(stored) };
}

export function oneLine(text: string, max: number) {
  return [...withoutControls(text).replace(/\s+/g, " ").trim()].slice(0, max).join("");
}

export function gluonId(file: string, screen?: string, state?: string) {
  return [file, screen, state && state !== "default" ? state : undefined].filter(Boolean).join("/");
}
export function parseGluon(id: string) {
  const [file = "", screen, state] = id.split("/");
  return { file, ...(screen && { screen }), ...(state && { state }) };
}
