// In the hand, the words of a note just pointed at: a sheet over the design, its field ready.
// Back puts it away and keeps the words for the same place; Cancel lets them go.
import { ModalBackdrop, ModalPanel } from "@matter/ui";
import { Composer } from "./Composer.js";

export function NoteSheet({
  draft,
  where,
  onSend,
  onClose,
}: {
  readonly draft: string;
  readonly where: string;
  readonly onSend: (words: string) => Promise<string | undefined>;
  readonly onClose: () => void;
}) {
  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel aria-label="New note" width="narrow">
        <p className="screens-comments-draft-where">{where}</p>
        <Composer
          draft={draft}
          label="Note"
          placeholder="Add a note"
          send="Pin note"
          autoFocus
          onSend={onSend}
          onCancel={onClose}
        />
      </ModalPanel>
    </ModalBackdrop>
  );
}
