// A sheet (the kit's end-panel drawer on a narrow page) goes away as its own Escape takes it: a
// Close inside one sends that Escape from where it is, so none stays open behind. In the hand
// the panel is a page over the design, and what is picked in it shows there.
import { useInHand, useSidebar } from "@matter/ui";

function putAway(from: HTMLElement | null): void {
  from?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

export function usePutAway(): (from: HTMLElement | null) => void {
  const inHand = useInHand();
  const { picked } = useSidebar();
  return inHand ? picked : putAway;
}
