// The design's page in the hand has the whole of its page: head and bar lie over it, and leave
// while something fills the phone (`useBare`): a screen alone, or Try it.
import { useFullPage } from "@matter/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

type Leave = { readonly back: () => void };
const BareContext = createContext<(leave: Leave | undefined) => void>(() => {});

export function FullStage({ children }: { readonly children: ReactNode }) {
  const [leave, setLeave] = useState<Leave>();
  useFullPage(leave !== undefined, () => leave?.back());
  return <BareContext.Provider value={setLeave}>{children}</BareContext.Provider>;
}

/** Takes the head and the bar away while `bare`; Back then calls `onBack`. */
export function useBare(bare: boolean, onBack: () => void): void {
  const set = useContext(BareContext);
  const back = useRef(onBack);
  back.current = onBack;
  useLayoutEffect(() => {
    if (!bare) return;
    set({ back: () => back.current() });
    return () => set(undefined);
  }, [bare, set]);
}
