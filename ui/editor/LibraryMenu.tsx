// The library's own "…" beside New: bringing files in, from a `.screens` file or a safety copy.
import { ActionMenu, Button, Icon, Tooltip, useActionMenu } from "@matter/ui";

const LABEL = "Open or restore a file";

export function LibraryMenu({
  label = LABEL,
  disabled = false,
  onOpenCopy,
  onRestore,
}: {
  label?: string;
  disabled?: boolean;
  onOpenCopy: () => void;
  onRestore: () => void;
}) {
  const menu = useActionMenu();
  return (
    <>
      <Tooltip label={label}>
        <Button
          icon={<Icon name="more" />}
          aria-label={label}
          disabled={disabled}
          {...(disabled ? {} : menu.button)}
        />
      </Tooltip>
      {!disabled && (
        <ActionMenu
          menu={menu}
          label={label}
          groups={[
            [
              {
                label: "Open a copy…",
                icon: "folder",
                onSelect: () => {
                  if (!disabled) onOpenCopy();
                },
              },
              {
                label: "Restore from a safety copy…",
                icon: "history",
                onSelect: () => {
                  if (!disabled) onRestore();
                },
              },
            ],
          ]}
        />
      )}
    </>
  );
}
