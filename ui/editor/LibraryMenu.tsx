// The library's own "…" beside New: bringing files in, from a `.screens` file or a safety copy.
import { ActionMenu, Button, Icon, Tooltip, useActionMenu } from "@matter/ui";

const LABEL = "Open or restore a file";

export function LibraryMenu({
  onOpenCopy,
  onRestore,
}: {
  onOpenCopy: () => void;
  onRestore: () => void;
}) {
  const menu = useActionMenu();
  return (
    <>
      <Tooltip label={LABEL}>
        <Button icon={<Icon name="more" />} aria-label={LABEL} {...menu.button} />
      </Tooltip>
      <ActionMenu
        menu={menu}
        label={LABEL}
        groups={[
          [
            { label: "Open a copy…", icon: "folder", onSelect: onOpenCopy },
            { label: "Restore from a safety copy…", icon: "history", onSelect: onRestore },
          ],
        ]}
      />
    </>
  );
}
