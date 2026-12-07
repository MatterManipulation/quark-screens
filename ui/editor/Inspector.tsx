// The Design panel: what the selection is and how it looks, in sections that show only
// when they apply. A screen with nothing picked shows the screen; no screen, the file's
// brief and its tokens.
import "./inspector/inspector.css";
import "./components/components-sheet.css";
import { Button } from "@matter/ui";
import type { Op } from "../../src/model/edit.js";
import type { DesignFile, Node, Screen } from "../../src/model/types.js";
import { AssetsPanel, useAssetUpload } from "./assets/AssetsPanel.js";
import { BriefSection } from "./brief/BriefSection.js";
import { ComponentInspector } from "./components/ComponentInspector.js";
import { Glyph } from "./glyph.js";
import { InspectPanel } from "./inspect/InspectPanel.js";
import { ComponentSection } from "./inspector/ComponentSection.js";
import { ContentSection } from "./inspector/ContentSection.js";
import { LayerHeader } from "./inspector/LayerHeader.js";
import { LayoutSection } from "./inspector/LayoutSection.js";
import { LinkSection } from "./inspector/LinkSection.js";
import { PositionSection } from "./inspector/PositionSection.js";
import type { Pictures } from "./inspector/ReferenceSection.js";
import { RunSection } from "./inspector/RunSection.js";
import { ScreenPanel } from "./inspector/ScreenPanel.js";
import { SizeSection } from "./inspector/SizeSection.js";
import {
  CornersSection,
  EffectsSection,
  FillSection,
  StrokeSection,
} from "./inspector/SurfaceSections.js";
import { TypeSection } from "./inspector/TypeSection.js";
import { makeTarget } from "./inspector/target.js";
import { type WidthEdit, WidthLine } from "./inspector/WidthLine.js";
import { StyleDials } from "./style/StyleDials.js";
import { TokensPanel } from "./tokens/TokensPanel.js";

type Props = {
  readonly doc: DesignFile;
  readonly screen: Screen | undefined;
  readonly state: string | undefined;
  readonly tree: Node | undefined;
  readonly layers: ReadonlySet<string>;
  readonly mode: string;
  readonly pictures: Pictures;
  readonly onApply: (ops: readonly Op[], label: string, join?: string) => string | undefined;
  readonly onState: (state: string | undefined) => void;
  /** Editing at another width than the screen's own. */
  readonly width?: WidthEdit;
  /** Inspect is on: the panel reads the picked layer, at this width when not the screen's own. */
  readonly inspect?: { readonly width?: number };
  /** Component picked on the Components Sheet: local edits directly, linked reads provenance. */
  readonly component?: {
    readonly id: string;
    readonly layer?: string;
    readonly canOpenLibrary?: boolean;
    readonly busyDetach?: boolean;
    readonly locked?: string;
    readonly onSelectLayer: (layerId: string) => void;
    readonly onBack: () => void;
    readonly onOpenLibrary?: (fileId: string) => void;
    readonly onDetach?: (componentId: string) => void;
  };
  /** Quiet action in the unselected Design header to link another file as a library. */
  readonly onLinkLibrary?: () => void;
  readonly locked?: string;
};

export function Inspector({
  doc,
  screen,
  state,
  tree,
  layers,
  mode,
  pictures,
  onApply,
  onState,
  width,
  inspect,
  component,
  onLinkLibrary,
  locked,
}: Props) {
  const assetUpload = useAssetUpload(pictures, onApply);
  if (component)
    return (
      <ComponentInspector
        doc={doc}
        componentId={component.id}
        layerId={component.layer}
        mode={mode}
        pictures={pictures}
        canOpenLibrary={component.canOpenLibrary}
        busyDetach={component.busyDetach}
        locked={component.locked}
        onApply={onApply}
        onSelectLayer={component.onSelectLayer}
        onBack={component.onBack}
        onOpenLibrary={component.onOpenLibrary}
        onDetach={component.onDetach}
      />
    );
  if (!screen || !tree)
    return (
      <>
        {onLinkLibrary && (
          <header className="screens-design-head">
            <h2 className="screens-design-head-title">Design</h2>
            <Button
              size="xs"
              variant="ghost"
              icon={<Glyph name="link" size={12} />}
              disabled={Boolean(locked)}
              title={locked}
              onClick={onLinkLibrary}
            >
              Link library…
            </Button>
          </header>
        )}
        <BriefSection brief={doc.brief} onApply={onApply} />
        <StyleDials doc={doc} mode={mode} onApply={onApply} />
        <AssetsPanel doc={doc} pictures={pictures} upload={assetUpload} />
        <TokensPanel doc={doc} mode={mode} onApply={onApply} />
      </>
    );
  if (inspect && screen)
    return (
      <InspectPanel
        doc={doc}
        screen={screen}
        state={state}
        mode={mode}
        width={inspect.width}
        layer={layers.size === 1 ? [...layers][0] : undefined}
        onApply={onApply}
      />
    );
  const target = layers.size
    ? makeTarget({ doc, mode, screen, state, tree, ids: [...layers], apply: onApply })
    : undefined;
  const line = width ? <WidthLine edit={width} /> : null;
  if (!target)
    return (
      <>
        {line}
        <ScreenPanel
          doc={doc}
          screen={screen}
          state={state}
          apply={onApply}
          pictures={pictures}
          onState={onState}
        />
      </>
    );
  return (
    <div className="screens-inspector" key={target.key}>
      {line}
      <LayerHeader t={target} onDefault={() => onState(undefined)} />
      <ComponentSection t={target} />
      <LayoutSection t={target} />
      <SizeSection t={target} apply={onApply} />
      <PositionSection t={target} />
      <FillSection t={target} />
      <StrokeSection t={target} />
      <CornersSection t={target} />
      <EffectsSection t={target} />
      <TypeSection t={target} />
      <RunSection t={target} />
      <ContentSection t={target} pictures={pictures} />
      {target.nodes.length === 1 && target.nodes[0] && (
        <LinkSection
          doc={doc}
          screen={screen}
          state={state}
          layer={target.nodes[0].id}
          apply={onApply}
        />
      )}
    </div>
  );
}
