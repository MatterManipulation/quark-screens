// A saved Version's design, read as what differs from the one read before it. The file as it is
// now needs no read: callers pass it as `now`.
import { useComputer, useRead } from "@matter/sdk/window";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Parts, partsOf, readParts } from "../../../src/model/parts.js";
import type { DesignFile } from "../../../src/model/types.js";
import { Library } from "../../../src/service.js";

type Ready = { readonly kind: "ready"; readonly rev: number; readonly doc: DesignFile };
export type VersionDoc =
  /** `last` is the Version that was ready before this one, to show until it is. */
  { readonly kind: "loading"; readonly last?: Ready } | { readonly kind: "gone" } | Ready;

type Held = { readonly rev: number; readonly doc: Parts };
/** The file as it stands, and as the backend last sent it. */
export type Now = { readonly rev: number; readonly doc: DesignFile; readonly saved?: Held };
/** A read, and the design it is asked over: only what differs from that one comes. `of` is the
 * computer and the file it is of: each has its own Version 4. */
type Asked = { readonly of: string; readonly rev: number; readonly over?: Held };

/** `now` is the file as it stands: that Version is not read again. */
export function useVersionDoc(file: string, rev: number | undefined, now?: Now): VersionDoc {
  const of = `${useComputer()?.on ?? ""}\0${file}`;
  const wanted = file && rev !== now?.rev ? rev : undefined;
  const [held, setAsked] = useState<Asked>();
  const asked = held?.of === of ? held : undefined;
  const over = asked?.over;
  const read = useRead(
    Library.version,
    asked && { file, rev: asked.rev, ...(over && { over: over.rev }) },
  );
  const answer = read.kind === "ready" ? read.value : undefined;
  const got = useMemo(() => {
    if (!answer) return undefined;
    const { parts, over: base } = answer as { readonly parts?: Parts; readonly over?: number };
    const own = parts ?? partsOf(answer as unknown as DesignFile);
    const whole = over && base === over.rev ? { ...over.doc, ...own } : own;
    // A screen the design it was asked over had the same is the same object, and isn't redrawn.
    return { parts: whole, doc: readParts(whole, over?.doc) };
  }, [answer, over]);

  const right = held === asked && asked?.rev === wanted;
  // One read at a time: of the Versions stepped over while it runs, only the last is read next.
  const waits = wanted !== undefined && read.kind === "loading";
  if (!right && !waits) {
    const base = !asked ? now?.saved : got ? { rev: asked.rev, doc: got.parts } : over;
    setAsked(wanted === undefined ? undefined : { of, rev: wanted, ...(base && { over: base }) });
  }

  const ready = useMemo<Ready | undefined>(
    () =>
      right && got && wanted !== undefined
        ? { kind: "ready", rev: wanted, doc: got.doc }
        : undefined,
    [right, got, wanted],
  );
  const last = useRef<{ readonly of: string; readonly ready: Ready }>(undefined);
  useEffect(() => {
    if (ready || wanted === undefined) last.current = ready && { of, ready };
  }, [ready, wanted, of]);
  if (now && rev === now.rev) return { kind: "ready", rev: now.rev, doc: now.doc };
  if (ready) return ready;
  if (wanted === undefined) return { kind: "loading" };
  if (right && read.kind === "failed") return { kind: "gone" };
  return { kind: "loading", ...(last.current?.of === of && { last: last.current.ready }) };
}
