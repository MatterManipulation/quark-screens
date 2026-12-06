// A screen's reference pictures: a small slot per state and mode, the picture `look against`
// compares with. An empty slot picks a file (or takes one dropped or pasted on it); a pinned
// one opens, is replaced or unpinned. Pinning goes through the file's ops, so Undo takes it back.
import "./references.css";
import { problemOf } from "@matter/sdk";
import { type QuarkClient, useCall } from "@matter/sdk/window";
import { ActionMenu, ProblemNotice, Tooltip, useActionMenu, Working } from "@matter/ui";
import { type ClipboardEvent, type DragEvent, useRef, useState } from "react";
import { assetPath, maxAssetBytes } from "../../../src/model/files.js";
import type { DesignFile, Screen } from "../../../src/model/types.js";
import { Library } from "../../../src/service.js";
import { Glyph } from "../glyph.js";
import { Section } from "./parts.js";
import {
  baseName,
  pictureExtensions,
  pinOps,
  type RefRow,
  type RefSlot,
  refRows,
  screenModes,
  slotWords,
  toBase64,
  unpinOps,
} from "./references.js";
import type { Apply } from "./target.js";

type Problem = { readonly code?: string; readonly message: string; readonly guidance?: string };
type Picked = { readonly name: string; readonly bytes: Uint8Array };

export type Pictures = {
  readonly client: QuarkClient;
  /** Where the file's pictures are kept on the quark's computer. */
  readonly dir: string;
};

const title = (mode: string) => (mode ? mode[0]?.toUpperCase() + mode.slice(1) : mode);

export function ReferenceSection({
  doc,
  screen,
  state,
  apply,
  pictures,
}: {
  doc: DesignFile;
  screen: Screen;
  state: string | undefined;
  apply: Apply;
  pictures: Pictures;
}) {
  const add = useCall(Library.addAsset);
  const [problem, setProblem] = useState<Problem | undefined>();
  const [sending, setSending] = useState<string | undefined>();
  const modes = screenModes(screen, doc.tokens.modes);
  const rows = refRows(screen, doc.tokens.modes, state);
  const { client, dir } = pictures;

  // An upload is waited for: what it pins goes into the file as it stands then, on the
  // screen it was pinned from (pinOps uses only its ID).
  const latestApply = useRef(apply);
  latestApply.current = apply;

  const pin = async (slot: RefSlot, picked: Picked) => {
    setProblem(undefined);
    if (!picked.bytes.length || picked.bytes.length > maxAssetBytes)
      return setProblem({ message: "Use a picture of up to 8 MB." });
    setSending(slot.key);
    const sent = await add.run({
      name: [...picked.name].slice(0, 120).join(""),
      data: toBase64(picked.bytes),
    });
    setSending(undefined);
    if (!sent.ok) {
      if (sent.problem) setProblem(sent.problem as Problem);
      return;
    }
    const name = [...picked.name].slice(0, 120).join("");
    const refused = latestApply.current(
      pinOps(screen, slot.key, { ...sent.value, name }),
      "Pin reference",
    );
    if (refused) setProblem({ message: refused });
  };

  const pick = async (row: RefRow, slot: RefSlot) => {
    try {
      const path = await client.pickFile({
        title: `Reference for ${slotWords(row, slot)}`,
        extensions: [...pictureExtensions],
      });
      if (!path) return;
      const answer = await fetch(client.fileUrl(path));
      if (!answer.ok) return setProblem({ message: "Screens couldn't read that file." });
      await pin(slot, { name: baseName(path), bytes: new Uint8Array(await answer.arrayBuffer()) });
    } catch (error) {
      setProblem(problemOf(error));
    }
  };

  const take = async (slot: RefSlot, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setProblem({ message: "Use PNG, JPEG or WebP." });
    await pin(slot, {
      name: file.name || "Pasted picture",
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  };

  const open = (asset: string) => {
    const kept = doc.assets?.[asset];
    if (!kept) return;
    client
      .openPath(assetPath(dir, asset, kept.type))
      .catch((error: unknown) => setProblem(problemOf(error)));
  };

  const ratio = typeof screen.h === "number" ? screen.w / screen.h : 3 / 4;
  return (
    <Section title="References">
      <table className="screens-refs">
        <thead>
          <tr>
            <th scope="col" className="screens-refs-corner">
              State
            </th>
            {modes.map((mode) => (
              <th key={mode} scope="col" className="screens-refs-mode">
                {title(mode)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.state}>
              <th scope="row" className="screens-refs-state">
                {row.name}
              </th>
              {row.slots.map((slot) => (
                <SlotCell
                  key={slot.key}
                  row={row}
                  slot={slot}
                  ratio={ratio}
                  url={slot.asset ? assetUrl(doc, dir, client, slot.asset) : undefined}
                  sending={sending === slot.key}
                  onPick={() => void pick(row, slot)}
                  onTake={(file) => void take(slot, file)}
                  onOpen={() => slot.asset && open(slot.asset)}
                  onUnpin={() => {
                    const ops = unpinOps(screen, row, slot);
                    if (ops) apply(ops, "Unpin reference");
                  }}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ProblemNotice problem={problem} />
    </Section>
  );
}

function assetUrl(doc: DesignFile, dir: string, client: QuarkClient, id: string) {
  const asset = doc.assets?.[id];
  return asset ? client.fileUrl(assetPath(dir, id, asset.type)) : undefined;
}

function SlotCell({
  row,
  slot,
  ratio,
  url,
  sending,
  onPick,
  onTake,
  onOpen,
  onUnpin,
}: {
  row: RefRow;
  slot: RefSlot;
  ratio: number;
  url: string | undefined;
  sending: boolean;
  onPick: () => void;
  onTake: (file: File | undefined) => void;
  onOpen: () => void;
  onUnpin: () => void;
}) {
  const [over, setOver] = useState(false);
  const pinned = slot.asset !== undefined;
  const menu = useActionMenu({ disabled: !pinned || sending });
  const words = slotWords(row, slot);
  const shared = slot.from === "state" || slot.from === "screen";
  const label = pinned
    ? `Reference for ${words}${shared ? ", every mode" : ""}`
    : `Pin a picture for ${words}`;
  const drop = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(false);
      onTake(event.dataTransfer.files[0]);
    },
    onPaste: (event: ClipboardEvent) => {
      const file = [...event.clipboardData.files].find((item) => item.type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      onTake(file);
    },
  };
  return (
    <td className="screens-refs-cell">
      <Tooltip label={label}>
        <button
          type="button"
          className="screens-ref-slot"
          style={{ aspectRatio: String(ratio) }}
          data-pinned={pinned || undefined}
          data-shared={shared || undefined}
          data-over={over || undefined}
          aria-label={label}
          aria-busy={sending || undefined}
          {...drop}
          {...(pinned ? { ...menu.target, ...menu.button } : { onClick: onPick })}
        >
          {sending ? (
            <Working label={`Pinning a picture for ${words}`} />
          ) : url ? (
            <img src={url} alt="" draggable={false} />
          ) : pinned ? (
            <Glyph name="image-off" size={14} />
          ) : (
            <Glyph name="image-plus" size={14} />
          )}
        </button>
      </Tooltip>
      {pinned && (
        <ActionMenu
          menu={menu}
          label={label}
          groups={[
            [
              { label: "Open", onSelect: onOpen },
              { label: "Replace…", onSelect: onPick },
            ],
            [{ label: shared ? "Unpin from every mode" : "Unpin", onSelect: onUnpin }],
          ]}
        />
      )}
    </td>
  );
}
