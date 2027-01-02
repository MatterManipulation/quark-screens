// A row's "…": its menu, shown on hover and while the row is chosen. It says when it
// opens and closes, so a list can hold still under it.
import { ActionMenu, Button, Icon, Tooltip, useActionMenu } from "@matter/ui";
import { useEffect, useRef } from "react";

export function RowMenu({
  label,
  name,
  groups,
  onOpen,
}: {
  label: string;
  /** Whose menu it is, which heads its sheet on a phone. */
  name?: string;
  groups: Parameters<typeof ActionMenu>[0]["groups"];
  onOpen?: (open: boolean) => void;
}) {
  const menu = useActionMenu();
  const open = menu.open;
  const told = useRef(onOpen);
  told.current = onOpen;
  useEffect(() => told.current?.(open), [open]);
  // A row that goes while its menu is open lets the list move again.
  useEffect(() => () => told.current?.(false), []);
  return (
    <>
      <Tooltip label={label}>
        <Button
          className="screens-row-menu"
          size="xs"
          icon={<Icon name="more" />}
          aria-label={label}
          {...menu.button}
        />
      </Tooltip>
      <ActionMenu menu={menu} label={label} name={name} groups={groups} />
    </>
  );
}
