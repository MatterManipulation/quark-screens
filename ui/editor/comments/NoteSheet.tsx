// In the hand, the words of a note just pointed at: a sheet over the design, its field ready.
import { ModalBackdrop, ModalPanel } from "@matter/ui";
import { Composer } from "./Composer.js";

export function NoteSheet({
  where,
  onSend,
  onCancel,
}: {
  readonly where: string;
  readonly onSend: (words: string) => Promise<string | undefined>;
  readonly onCancel: () => void;
}) {
  return (
    <ModalBackdrop onClose={onCancel}>
      <ModalPanel aria-label="New note" width="narrow">
        <p className="screens-comments-draft-where">{where}</p>
        <Composer
          label="Note"
          placeholder="Add a note"
          send="Pin note"
          autoFocus
          onSend={onSend}
          onCancel={onCancel}
        />
      </ModalPanel>
    </ModalBackdrop>
  );
}
