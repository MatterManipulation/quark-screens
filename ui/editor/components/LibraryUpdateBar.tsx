// Library Update Review: top bar + existing side-by-side Compare view for pulling a newer
// saved Version of a linked library. Never breaks screens silently: if `broken.length > 0`,
// lists every removed/incompatible item plainly and offers "Keep removed items locally & pull".
import { useCall } from "@matter/sdk/window";
import { Button, ProblemNotice, useWindowKeys } from "@matter/ui";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { DesignFile } from "../../../src/model/types.js";
import { type BrokenWire, Library, type OptionWire } from "../../../src/service.js";
import { Compare } from "../keep/Compare.js";
import type { AssetUrlOf } from "../keep/SideView.js";
import { buildLibraryUpdateParts } from "./model.js";

export type LibraryUpdatePreview = {
  readonly fileId: string;
  readonly baseRev: number;
  readonly kit: string;
  readonly title: string;
  readonly fromRev: number;
  readonly toRev: number;
  readonly note?: string;
  readonly currentDoc: DesignFile;
  readonly updatedDoc: DesignFile;
  readonly updatedDocText: string;
  readonly screens: readonly string[];
  readonly broken: readonly BrokenWire[];
  readonly canKeepRemoved: boolean;
};

type Props = {
  readonly fileId: string;
  readonly preview: LibraryUpdatePreview;
  readonly mode: string;
  readonly saved: boolean;
  readonly assetUrlOf: AssetUrlOf;
  readonly onCancel: () => void;
  readonly onPulled: (title: string, version: number) => void;
  readonly onGoTo: (screen: string) => void;
};

function describeBroken(item: BrokenWire, toRev: number): string {
  switch (item.kind) {
    case "component":
      return `Component ${item.name ?? item.id} (${item.id}) was removed in v${toRev}.`;
    case "variant":
      return `${item.name ?? item.id}: ${item.problem ?? "uses a removed variant or property."}`;
    case "token":
      return `Token {${item.id}} was removed in v${toRev}.`;
    case "motion":
      return `Motion ${item.name ?? item.id} (${item.id}) was removed in v${toRev}.`;
  }
}

export function LibraryUpdateBar({
  fileId,
  preview,
  mode,
  saved,
  assetUrlOf,
  onCancel,
  onPulled,
  onGoTo,
}: Props) {
  const pull = useCall(Library.pullLibraryUpdate);
  const bar = useBarHeight();
  const activeFileRef = useRef(fileId);
  activeFileRef.current = fileId;
  useWindowKeys((event) => {
    if (event.key === "Escape") onCancel();
  });

  const parts = useMemo(
    () =>
      buildLibraryUpdateParts(preview.currentDoc, preview.updatedDoc, preview.kit, preview.screens),
    [preview],
  );

  const option: OptionWire = useMemo(
    () => ({
      name: `${preview.title} v${preview.toRev}`,
      doc: preview.updatedDocText,
      screens: preview.screens,
      tokens: parts.filter((part) => part.kind === "token").length,
      parts,
    }),
    [preview, parts],
  );

  const hasBroken = preview.broken.length > 0;

  const wrongFile = preview.fileId !== fileId;

  const handlePull = async () => {
    if (!saved || pull.busy || wrongFile) return;
    const answer = await pull.run({
      file: preview.fileId,
      base: preview.baseRev,
      id: preview.kit,
      version: preview.toRev,
      ...(hasBroken && { keepRemoved: true }),
    });
    if (answer.ok && activeFileRef.current === preview.fileId) {
      onPulled(preview.title, answer.value.version);
    }
  };

  const summary = [
    preview.screens.length > 0
      ? `${preview.screens.length} ${preview.screens.length === 1 ? "screen" : "screens"}`
      : undefined,
    parts.filter((part) => part.kind === "component").length > 0
      ? `${parts.filter((part) => part.kind === "component").length} ${parts.filter((part) => part.kind === "component").length === 1 ? "component" : "components"}`
      : undefined,
    parts.filter((part) => part.kind === "token").length > 0
      ? `${parts.filter((part) => part.kind === "token").length} ${parts.filter((part) => part.kind === "token").length === 1 ? "token" : "tokens"}`
      : undefined,
  ].filter(Boolean);

  return (
    <>
      <section
        ref={bar}
        className="screens-proposal screens-lib-update-bar"
        aria-label={`Review update for ${preview.title}`}
      >
        <div className="screens-lib-update-row">
          <div className="screens-proposal-words">
            <span className="screens-proposal-who">
              <strong>{preview.title}</strong> · v{preview.fromRev} → v{preview.toRev}
            </span>
            <span className="screens-proposal-note">
              {preview.note ? `${preview.note} · ` : ""}
              {summary.length > 0
                ? `Updates ${summary.join(", ")}`
                : "No visual changes to current screens"}
            </span>
          </div>
          <div className="screens-proposal-acts">
            <Button size="sm" variant="ghost" disabled={pull.busy} onClick={onCancel}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              busy={pull.busy}
              disabled={!saved || wrongFile}
              title={!saved ? "Saving your last change first" : undefined}
              onClick={() => void handlePull()}
            >
              {hasBroken ? "Keep removed items locally & pull" : "Pull update"}
            </Button>
          </div>
        </div>

        {hasBroken && (
          <div className="screens-lib-update-broken" role="alert">
            <p className="screens-lib-update-broken-title">
              This update removes{" "}
              {preview.broken.length === 1 ? "1 item" : `${preview.broken.length} items`} still used
              in this file. Pulling will copy {preview.broken.length === 1 ? "it" : "them"} into
              this file so no screen breaks:
            </p>
            <ul className="screens-lib-update-broken-list">
              {preview.broken.map((item) => (
                <li key={`${item.kind}:${item.id}`}>{describeBroken(item, preview.toRev)}</li>
              ))}
            </ul>
          </div>
        )}

        <ProblemNotice problem={pull.problem} />
      </section>

      <Compare
        current={preview.currentDoc}
        proposed={preview.updatedDoc}
        option={option}
        mode={mode}
        assetUrlOf={assetUrlOf}
        onGoTo={(id) => {
          onCancel();
          onGoTo(id);
        }}
      />
    </>
  );
}

/** Measure the bar's height so Compare always starts cleanly below it. */
function useBarHeight() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const stage = element?.parentElement;
    if (!element || !stage) return;
    const set = () => stage.style.setProperty("--screens-bar-h", `${element.offsetHeight}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(element);
    return () => {
      watch.disconnect();
      stage.style.removeProperty("--screens-bar-h");
    };
  });
  return ref;
}
