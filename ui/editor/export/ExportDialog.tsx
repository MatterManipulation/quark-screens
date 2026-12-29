// Export…: a still of one screen, or the code packet, from the file as it is or a saved
// Version. Matter's save picks the place; the saved path shows with Show in folder.
import { problemOf } from "@matter/sdk";
import { type QuarkClient, useCall, useLive, useRead } from "@matter/sdk/window";
import {
  Button,
  ListState,
  MenuField,
  ModalBackdrop,
  ModalPanel,
  ProblemNotice,
  Segmented,
} from "@matter/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { fileName } from "../../../src/export/names.js";
import { stillPlan } from "../../../src/export/still.js";
import { screenById } from "../../../src/model/edit.js";
import { assetUrlIn } from "../../../src/model/files.js";
import { type FileSummary, Library } from "../../../src/service.js";
import { openFailure, parseDoc } from "../useDesign.js";
import { useVersionDoc } from "../versions/useVersionDoc.js";
import { versionChoices } from "../versions/words.js";
import { PacketPane } from "./PacketPane.js";
import { firstStill, type StillChoice, StillPane } from "./StillPane.js";
import "./export.css";

type Kind = "still" | "packet";
type Problem = Parameters<typeof ProblemNotice>[0]["problem"];

export function ExportDialog({
  file,
  client,
  onClose,
}: {
  file: FileSummary;
  client: QuarkClient;
  onClose: () => void;
}) {
  const opened = useRead(Library.wholeFile, { file: file.id });
  const { assets } = useLive(Library.files);
  const now = useMemo(
    () =>
      opened.kind === "ready"
        ? { rev: opened.value.rev, doc: parseDoc(opened.value.doc) }
        : undefined,
    [opened],
  );
  const current = now?.rev ?? file.rev;
  const [rev, setRev] = useState<number>();
  const from = rev ?? current;
  const versions = useRead(Library.versions, { file: file.id, offset: 0 });
  const choices = versionChoices(current, versions.kind === "ready" ? versions.value.versions : []);
  const picked = useVersionDoc(file.id, now ? from : undefined, now);
  const doc = picked.kind === "ready" ? picked.doc : undefined;
  const [kind, setKind] = useState<Kind>("still");
  const [still, setStill] = useState<StillChoice>();
  const [saved, setSaved] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [failed, setFailed] = useState<Problem>();
  const stillCall = useCall(Library.exportStill);
  const packetCall = useCall(Library.exportPacket);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  // A screen the picked Version doesn't have starts again from its start screen.
  const choice =
    still && doc && screenById(doc, still.screen) ? still : doc ? firstStill(doc) : undefined;
  const assetUrl = useMemo(
    () => (doc ? assetUrlIn(doc, assets, (path) => client.fileUrl(path)) : () => undefined),
    [doc, assets, client],
  );
  const busy = picking || stillCall.busy || packetCall.busy;

  const exportNow = async () => {
    if (!doc || !choice || busy) return;
    setSaved(undefined);
    setFailed(undefined);
    setPicking(true);
    let path: string | null;
    try {
      const plan = stillPlan(doc, file.title, choice);
      path = await client.pickSaveFile(
        kind === "still"
          ? {
              title: "Save the still",
              suggestedName: plan.gone === undefined ? plan.name : `${fileName(file.title)}.png`,
              extensions: [choice.format],
            }
          : { title: "Save the code packet", suggestedName: fileName(`${file.title} packet`) },
      );
    } catch (error) {
      if (live.current) setFailed(problemOf(error));
      return;
    } finally {
      if (live.current) setPicking(false);
    }
    if (!path || !live.current) return;
    const result =
      kind === "still"
        ? await stillCall.run({
            file: file.id,
            path,
            ...choice,
            ...(from !== current && { rev: from }),
          })
        : await packetCall.run({ file: file.id, path, ...(from !== current && { rev: from }) });
    if (live.current && result.ok) setSaved(result.value.path);
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel
        as="form"
        aria-labelledby="screens-export-title"
        width="medium"
        className="screens-dialog screens-export"
        onSubmit={(event) => {
          event.preventDefault();
          void exportNow();
        }}
      >
        <div className="screens-export-head">
          <h2 id="screens-export-title">Export {file.title}</h2>
          <Segmented
            label="What to export"
            value={kind}
            options={[
              { value: "still", label: "Still" },
              { value: "packet", label: "Code packet" },
            ]}
            onChange={(next) => {
              setKind(next);
              setSaved(undefined);
            }}
          />
        </div>
        <div className="screens-export-row screens-export-from">
          <span className="screens-export-label" aria-hidden="true">
            From
          </span>
          <MenuField
            label="Version"
            size="sm"
            className="screens-export-menu"
            value={String(from)}
            options={choices}
            onChange={(value) => {
              setRev(Number(value));
              setSaved(undefined);
            }}
          />
        </div>
        {/* One height for Still and Code packet, so the dialog never jumps as they switch;
            on a short window only this scrolls and the acts stay in view. */}
        <div className="screens-export-body">
          {!doc || !choice ? (
            <ListState
              tone={opened.kind === "failed" || picked.kind === "gone" ? "danger" : "loading"}
            >
              {opened.kind === "failed"
                ? openFailure(opened.problem)
                : picked.kind === "gone"
                  ? "That Version isn't kept any more."
                  : "Opening…"}
            </ListState>
          ) : kind === "still" ? (
            <StillPane doc={doc} choice={choice} assetUrl={assetUrl} onChange={setStill} />
          ) : (
            <PacketPane doc={doc} />
          )}
          {saved && (
            <div className="screens-export-saved" role="status">
              <span className="screens-export-path">Saved to {saved}</span>
              <Button size="sm" onClick={() => void client.showInFolder(saved)}>
                Show in folder
              </Button>
            </div>
          )}
          <ProblemNotice
            problem={failed ?? (kind === "still" ? stillCall.problem : packetCall.problem)}
          />
        </div>
        <div className="screens-dialog-actions">
          <Button onClick={onClose}>{saved ? "Close" : "Cancel"}</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!doc}>
            {busy && !picking ? "Exporting…" : "Export…"}
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
