// The Design page in the hand: the screen's panel with its layers under it, as nothing is
// picked on the design by a finger. A layer picked there has the page; Back returns.
import { Button, Icon, useEscapeToClose } from "@matter/ui";
import type { ComponentProps, ReactNode } from "react";
import { Section } from "../editor/inspector/parts.js";
import { LayerTree } from "../editor/LayerTree.js";

export function PhonePanel({
  screen,
  shown,
  onScreen,
  layers,
  children,
}: {
  /** The screen's name. */
  readonly screen: string;
  /** The page is in front, so Back is its own first. */
  readonly shown: boolean;
  readonly onScreen: () => void;
  readonly layers: ComponentProps<typeof LayerTree>;
  readonly children: ReactNode;
}) {
  const picked = layers.selected.size > 0;
  useEscapeToClose(onScreen, picked && shown);
  return (
    <>
      {picked && (
        <Button variant="ghost" icon={<Icon name="chevronLeft" />} onClick={onScreen}>
          {screen}
        </Button>
      )}
      {children}
      {!picked && (
        <Section title="Layers">
          <LayerTree {...layers} />
        </Section>
      )}
    </>
  );
}
