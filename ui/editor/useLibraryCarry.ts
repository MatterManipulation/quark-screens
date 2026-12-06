// Save a copy… and Open a copy…: a design file out to a `.screens` file the person places with
// Matter's save, and one they pick brought in as a new file. One line says how it went.
import { problemOf } from "@matter/sdk";
import { type QuarkClient, useCall, useComputer } from "@matter/sdk/window";
import { useEffect, useRef, useState } from "react";
import { type FileSummary, Library } from "../../src/service.js";
import { archiveName } from "./library-words.js";

type Problem = { readonly code?: string; readonly message: string; readonly guidance?: string };

/** What the library says about the last Save or Open, until the next or a dismiss. */
export type CarryNotice =
  | { readonly kind: "busy"; readonly words: string }
  | { readonly kind: "saved"; readonly words: string; readonly path: string }
  | { readonly kind: "problem"; readonly problem: Problem };

export function useLibraryCarry(client: QuarkClient, onOpened: (id: string) => void) {
  const computer = useComputer();
  const reachedRef = useRef(computer?.reached !== false);
  reachedRef.current = computer?.reached !== false;
  const exportCall = useCall(Library.exportFile);
  const importCall = useCall(Library.importFile);
  const [notice, setNotice] = useState<CarryNotice>();
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** A chooser that can't open says why, as any failure does. */
  const choose = async (pick: () => Promise<string | null>) => {
    try {
      const result = await pick();
      return live.current && reachedRef.current ? result : null;
    } catch (error) {
      if (live.current) setNotice({ kind: "problem", problem: problemOf(error) });
      return null;
    }
  };

  const saveCopy = async (file: FileSummary) => {
    if (!reachedRef.current) return;
    const path = await choose(() =>
      client.pickSaveFile({
        title: `Save a copy of ${file.title}`,
        suggestedName: archiveName(file.title),
        extensions: ["screens"],
      }),
    );
    if (!path || !live.current || !reachedRef.current) return;
    setNotice({ kind: "busy", words: `Saving a copy of ${file.title}…` });
    const result = await exportCall.run({ file: file.id, path });
    if (!live.current) return;
    if (result.ok)
      setNotice({ kind: "saved", words: `Saved a copy of ${file.title}`, path: result.value.path });
    else setNotice(result.problem ? { kind: "problem", problem: result.problem } : undefined);
  };

  const openCopy = async () => {
    if (!reachedRef.current) return;
    const path = await choose(() =>
      client.pickFile({ title: "Open a copy of a design file", extensions: ["screens"] }),
    );
    if (!path || !live.current || !reachedRef.current) return;
    setNotice({ kind: "busy", words: "Opening a copy…" });
    const result = await importCall.run({ path });
    if (!live.current) return;
    if (result.ok) {
      setNotice(undefined);
      onOpened(result.value.id);
    } else setNotice(result.problem ? { kind: "problem", problem: result.problem } : undefined);
  };

  return {
    notice,
    dismiss: () => setNotice(undefined),
    saveCopy,
    openCopy,
  };
}
