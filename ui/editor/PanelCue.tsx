// On a phone the end panel is a sheet the editor opens when the person asks for it (the
// design panel from the title's sheet, or a note just pointed at). It must ask from inside
// the SidebarLayout, so this draws nothing and only asks.
import { useInHand, useSidebar } from "@matter/ui";
import { useEffect, useRef } from "react";

/** How long a page of the hand takes to leave. */
const PAGE_MS = 320;

type Props = {
  /** Changes each time the panel should open; undefined asks nothing. */
  readonly ask: string | undefined;
  /** The person put the panel away after it was open. */
  readonly onAway: () => void;
};

export function PanelCue({ ask, onAway }: Props) {
  const { showEndPanel, endPanelCollapsed } = useSidebar();
  // Read the latest without asking again when only the callbacks change.
  const show = useRef(showEndPanel);
  show.current = showEndPanel;
  const away = useRef(onAway);
  away.current = onAway;
  // A panel just given to the layout is laid out (a drawer, or beside the board) on the
  // next frame; asking before that would be undone as it settles.
  useEffect(() => {
    if (ask === undefined) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => show.current());
    });
    return () => cancelAnimationFrame(frame);
  }, [ask]);
  const wasOpen = useRef(false);
  const inHand = useInHand();
  useEffect(() => {
    if (!endPanelCollapsed) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      if (!inHand) return away.current();
      // There it is a page, and keeps what it holds until it has slid away.
      const timer = setTimeout(() => away.current(), PAGE_MS);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [endPanelCollapsed, inHand]);
  return null;
}

/** Says whether the end panel shows (beside the board or as an open sheet), read from inside
 * the layout, so the sidebar keeps its width while a phone's panel is put away. */
export function EndPanelShown({ onChange }: { readonly onChange: (shown: boolean) => void }) {
  const { endPanelCollapsed } = useSidebar();
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => change.current(!endPanelCollapsed), [endPanelCollapsed]);
  return null;
}
