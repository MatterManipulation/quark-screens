// The open file's design, and what a waiting change would make of it, read from their parts.
import { useEffect, useMemo, useRef } from "react";
import { type Parts, readParts } from "../../src/model/parts.js";
import type { DesignFile } from "../../src/model/types.js";
import type { OpenFile, OptionWire } from "../../src/service.js";

/** The design in `parts`: a screen that did not change since the last one is the same object. */
export function useParts(parts: Parts): DesignFile;
export function useParts(parts: Parts | undefined): DesignFile | undefined;
export function useParts(parts: Parts | undefined): DesignFile | undefined {
  const last = useRef<Parts>(undefined);
  const doc = parts && readParts(parts, last.current);
  useEffect(() => {
    if (parts) last.current = parts;
  }, [parts]);
  return doc;
}

/** What Keep would make of the option, over the file as it is saved now. */
export function useOptionDoc(open: OpenFile | undefined, option: OptionWire | undefined) {
  const [doc, patch] = [open?.doc, option?.patch];
  return useMemo(() => doc && patch && readParts({ ...doc, ...patch }, doc), [doc, patch]);
}
