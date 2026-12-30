// The stored designs that passed the full check, so a start reads them without checking them
// again. Each is known by its exact text and by this build of Screens: a changed byte, a
// damaged row or another build's rules (an update, a change made here) is checked as ever.
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { DesignFile } from "../model/types.js";
import { passedCheck } from "../model/validate.js";
import { decodeDoc, encode } from "./shared.js";

/** Beside the database, a line a design. Without it, or cut short, designs are checked again. */
export const CHECKED_FILE = "checked";

export function makeChecked(dataDir: string, build = fileURLToPath(import.meta.url)) {
  const path = join(dataDir, CHECKED_FILE);
  let rules: Buffer = randomBytes(32);
  const keyOf = (text: string) => createHash("sha256").update(rules).update(text).digest("hex");
  const before = new Set<string>();
  try {
    rules = createHash("sha256").update(readFileSync(build)).digest();
    for (const key of readFileSync(path, "utf8").split("\n")) before.add(key);
  } catch {
    // None yet: every design is checked.
  }
  const now = new Set<string>();

  return {
    /** A stored design, as `decodeDoc` answers it. */
    read(text: string): DesignFile | undefined {
      const key = keyOf(text);
      if (before.has(key) || now.has(key)) {
        now.add(key);
        return JSON.parse(text) as DesignFile;
      }
      const doc = decodeDoc(text);
      // One the check rewrites is stored as it was, so it is checked each time.
      if (!doc || encode(doc) !== text) return doc;
      now.add(key);
      try {
        // At once: a start too slow for Matter's limit goes on from here at the next.
        appendFileSync(path, `${key}\n`, { mode: 0o600 });
      } catch {
        // The next start checks it again.
      }
      return doc;
    },
    /** Notes the designs held as the run ends, those that passed the check since. */
    close(docs: Iterable<DesignFile>) {
      for (const doc of new Set(docs)) {
        if (!passedCheck(doc)) continue;
        const text = encode(doc);
        const key = keyOf(text);
        // Read back it must be the very design that passed.
        if (!now.has(key) && isDeepStrictEqual(JSON.parse(text), doc)) now.add(key);
      }
      writeFileSync(path, [...now, ""].join("\n"), { mode: 0o600 });
    },
  };
}
