// The library's own "…" beside New: bringing files in, from a `.screens` file or a safety copy.
import {
  ActionMenu,
  Button,
  Icon,
  Tooltip,
  useActionMenu,
  useInHand,
  WindowActions,
} from "@matter/ui";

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
  const inHand = useInHand();
  const groups = [
    [
      {
        label: "Open a copy…",
        icon: "folder" as const,
        onSelect: () => {
          if (!disabled) onOpenCopy();
        },
      },
      {
        label: "Restore from a safety copy…",
        icon: "history" as const,
        onSelect: () => {
          if (!disabled) onRestore();
        },
      },
    ],
  ];
  // The list's own "…", in its page's head.
  if (inHand) return <WindowActions more={disabled ? [] : groups} />;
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
      {!disabled && <ActionMenu menu={menu} label={label} groups={groups} />}
    </>
  );
}
