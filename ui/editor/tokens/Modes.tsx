// The modes as column heads over every group: each renamed in place or removed from its
// menu. The mode the board shows is marked.
import { ActionMenu, RenameField, Tooltip, useActionMenu } from "@matter/ui";

type Props = {
  readonly modes: readonly string[];
  /** The mode the board shows now. */
  readonly shown: string;
  readonly renaming: string | undefined;
  readonly onStartRename: (mode: string) => void;
  readonly onRename: (mode: string, to: string | null) => void;
  readonly onRemove: (mode: string) => void;
};

export function ModeHeads({ modes, shown, renaming, onStartRename, onRename, onRemove }: Props) {
  return (
    <div className="screens-tok-modes">
      <span className="screens-tok-modes-lead">{modes.length > 1 ? "Modes" : "Mode"}</span>
      {modes.map((mode) =>
        mode === renaming ? (
          <RenameField
            key={mode}
            name={mode}
            label="Mode name"
            className="screens-tok-rename"
            onDone={(next) => onRename(mode, next)}
          />
        ) : (
          <ModeHead
            key={mode}
            mode={mode}
            shown={mode === shown}
            removable={modes.length > 1}
            onRename={() => onStartRename(mode)}
            onRemove={() => onRemove(mode)}
          />
        ),
      )}
    </div>
  );
}

function ModeHead({
  mode,
  shown,
  removable,
  onRename,
  onRemove,
}: {
  mode: string;
  shown: boolean;
  removable: boolean;
  onRename: () => void;
  onRemove: () => void;
}) {
  const menu = useActionMenu();
  const head = (
    <button
      type="button"
      className="screens-tok-mode"
      data-shown={shown || undefined}
      aria-label={`${mode}${shown ? ", shown on the board" : ""}`}
      {...menu.target}
      {...menu.button}
    >
      <span className="screens-tok-mode-words">{mode}</span>
    </button>
  );
  return (
    <>
      {shown ? <Tooltip label="Shown on the board">{head}</Tooltip> : head}
      <ActionMenu
        menu={menu}
        label={`Mode ${mode}`}
        groups={[
          [{ label: "Rename…", onSelect: onRename }],
          [
            {
              label: "Remove…",
              danger: true,
              disabled: removable ? false : "A file keeps one mode at least",
              onSelect: onRemove,
            },
          ],
        ]}
      />
    </>
  );
}
