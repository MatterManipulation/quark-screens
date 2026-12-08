// Inspector views when a component is picked on the Components Sheet:
// - Local component: editable component name, clickable layer list, and full Inspector sections
//   bound to `set` with `component` (direct editing without leaving the file).
// - Linked component: read-only provenance, props summary, usage count, Open in <Library>,
//   and Copy to this file (Detach).
import { Button, RenameField, Tooltip } from "@matter/ui";
import { useMemo, useState } from "react";
import { ownerOf, screensUsing } from "../../../src/model/components.js";
import type { Op } from "../../../src/model/edit.js";
import {
  componentProvenance,
  effectiveComponents,
  withLibraries,
} from "../../../src/model/library-view.js";
import { findNode } from "../../../src/model/states.js";
import type { Component, DesignFile, LinkedLibrary } from "../../../src/model/types.js";
import { Glyph, layerGlyph, layerName } from "../glyph.js";
import { ComponentSection } from "../inspector/ComponentSection.js";
import { ContentSection } from "../inspector/ContentSection.js";
import { LayerHeader } from "../inspector/LayerHeader.js";
import { LayoutSection } from "../inspector/LayoutSection.js";
import { PositionSection } from "../inspector/PositionSection.js";
import type { Pictures } from "../inspector/ReferenceSection.js";
import { RunSection } from "../inspector/RunSection.js";
import { SizeSection } from "../inspector/SizeSection.js";
import {
  CornersSection,
  EffectsSection,
  FillSection,
  StrokeSection,
} from "../inspector/SurfaceSections.js";
import { TypeSection } from "../inspector/TypeSection.js";
import { type ActiveVariant, makeComponentTarget, resolveVariant } from "../inspector/target.js";
import { componentLayerList, propSummary, variantLabel } from "./model.js";

type Props = {
  readonly doc: DesignFile;
  readonly componentId: string;
  readonly layerId: string | undefined;
  readonly mode: string;
  readonly pictures: Pictures;
  /** Primary variant active in the Studio Workbench; edits land in its delta when non-default. */
  readonly activeVariant?: ActiveVariant;
  /** True when shown beside the Studio Workbench (`‹ Components` owns going back). */
  readonly inWorkbench?: boolean;
  readonly canOpenLibrary?: boolean;
  readonly busyDetach?: boolean;
  readonly locked?: string;
  readonly onApply: (ops: readonly Op[], label: string, join?: string) => string | undefined;
  readonly onSelectLayer: (layerId: string) => void;
  readonly onBack: () => void;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onDetach?: (componentId: string) => void;
};

export function ComponentInspector({
  doc,
  componentId,
  layerId,
  mode,
  pictures,
  activeVariant,
  inWorkbench,
  canOpenLibrary,
  busyDetach,
  locked,
  onApply,
  onSelectLayer,
  onBack,
  onOpenLibrary,
  onDetach,
}: Props) {
  const provenance = componentProvenance(doc, componentId);
  const component = effectiveComponents(doc)?.[componentId];
  const viewDoc = useMemo(() => withLibraries(doc), [doc]);
  const uses = useMemo(
    () => screensUsing(viewDoc, new Set([componentId])).size,
    [viewDoc, componentId],
  );

  if (!component || !provenance) return null;

  if (provenance.kind === "library") {
    const library = doc.libraries?.[provenance.kit];
    if (!library) return null;
    return (
      <LinkedComponentInspector
        componentId={componentId}
        sourceId={provenance.sourceId}
        component={component}
        library={library}
        uses={uses}
        inWorkbench={inWorkbench}
        canOpenLibrary={canOpenLibrary}
        busyDetach={busyDetach}
        locked={locked}
        onBack={onBack}
        onOpenLibrary={onOpenLibrary}
        onDetach={onDetach}
      />
    );
  }

  return (
    <LocalComponentInspector
      doc={doc}
      componentId={componentId}
      component={component}
      layerId={layerId}
      mode={mode}
      pictures={pictures}
      activeVariant={activeVariant}
      inWorkbench={inWorkbench}
      uses={uses}
      onApply={onApply}
      onSelectLayer={onSelectLayer}
      onBack={onBack}
    />
  );
}

function LinkedComponentInspector({
  componentId,
  sourceId,
  component,
  library,
  uses,
  inWorkbench,
  canOpenLibrary,
  busyDetach,
  locked,
  onBack,
  onOpenLibrary,
  onDetach,
}: {
  readonly componentId: string;
  readonly sourceId: string;
  readonly component: Component;
  readonly library: LinkedLibrary;
  readonly uses: number;
  readonly inWorkbench?: boolean;
  readonly canOpenLibrary?: boolean;
  readonly busyDetach?: boolean;
  readonly locked?: string;
  readonly onBack: () => void;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onDetach?: (componentId: string) => void;
}) {
  const props = Object.entries(component.props ?? {});
  return (
    <div className="screens-inspector">
      <header className="screens-comp-insp-head">
        <div className="screens-comp-insp-top">
          <Glyph name="component" size={14} className="screens-insp-title-glyph" />
          <h2 className="screens-insp-title" data-static="">
            {component.name}
          </h2>
          {!inWorkbench && (
            <Tooltip label="Show file design">
              <Button
                size="xs"
                variant="ghost"
                aria-label="Close component inspector"
                icon={<Glyph name="x" size={12} />}
                onClick={onBack}
              />
            </Tooltip>
          )}
        </div>
        <p className="screens-comp-insp-id">
          From {library.title} · v{library.rev} · {componentId}
        </p>
        <p className="screens-insp-note">
          {uses === 0
            ? "Not used on any screen yet."
            : uses === 1
              ? "Used on 1 screen in this file."
              : `Used on ${uses} screens in this file.`}
        </p>
        <div className="screens-comp-insp-acts">
          {canOpenLibrary && onOpenLibrary && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Glyph name="external-link" size={13} />}
              onClick={() => onOpenLibrary(library.file)}
            >
              Open in {library.title}
            </Button>
          )}
          {onDetach && (
            <Button
              size="sm"
              variant="primary"
              icon={<Glyph name="copy" size={13} />}
              busy={busyDetach}
              disabled={Boolean(locked)}
              title={locked}
              onClick={() => onDetach(componentId)}
            >
              Copy to this file
            </Button>
          )}
        </div>
        {!canOpenLibrary && (
          <p className="screens-insp-note">
            Source file isn&apos;t on this computer. Copy to this file to edit locally.
          </p>
        )}
      </header>

      <section className="screens-insp-section" aria-label="Component properties">
        <div className="screens-insp-section-head">
          <h3 className="screens-insp-section-title">Properties</h3>
        </div>
        {props.length === 0 ? (
          <p className="screens-insp-note">No configurable properties.</p>
        ) : (
          <ul className="screens-comp-props-list">
            {props.map(([name, prop]) => (
              <li key={name} className="screens-comp-prop-item">
                <span className="screens-comp-prop-name">{name}</span>
                <span className="screens-comp-prop-desc">{propSummary(prop)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="screens-insp-section" aria-label="Provenance">
        <div className="screens-insp-section-head">
          <h3 className="screens-insp-section-title">Library source</h3>
        </div>
        <p className="screens-insp-note">
          Linked from <strong>{library.title}</strong> (Version {library.rev}) as{" "}
          <code>{sourceId}</code>. Read-only here so updates stay clean.
        </p>
      </section>
    </div>
  );
}

function LocalComponentInspector({
  doc,
  componentId,
  component,
  layerId,
  mode,
  pictures,
  activeVariant,
  inWorkbench,
  uses,
  onApply,
  onSelectLayer,
  onBack,
}: {
  readonly doc: DesignFile;
  readonly componentId: string;
  readonly component: Component;
  readonly layerId: string | undefined;
  readonly mode: string;
  readonly pictures: Pictures;
  readonly activeVariant?: ActiveVariant;
  readonly inWorkbench?: boolean;
  readonly uses: number;
  readonly onApply: (ops: readonly Op[], label: string, join?: string) => string | undefined;
  readonly onSelectLayer: (layerId: string) => void;
  readonly onBack: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const variant = useMemo(
    () => resolveVariant(component, activeVariant),
    [component, activeVariant],
  );
  const activeTree = variant ? variant.tree : component.root;
  const allLayers = useMemo(() => componentLayerList(activeTree), [activeTree]);
  const activeLayer =
    layerId && (findNode(activeTree, layerId) || ownerOf(layerId)) ? layerId : component.root.id;
  const target = useMemo(
    () =>
      makeComponentTarget({
        doc,
        mode,
        componentId,
        component,
        ids: [activeLayer],
        ...(activeVariant !== undefined && { activeVariant }),
        apply: onApply,
      }),
    [doc, mode, componentId, component, activeLayer, activeVariant, onApply],
  );
  const components = effectiveComponents(doc);
  const props = Object.entries(component.props ?? {});

  return (
    <div className="screens-inspector">
      <header className="screens-comp-insp-head">
        <div className="screens-comp-insp-top">
          <Glyph name="component" size={14} className="screens-insp-title-glyph" />
          {renaming ? (
            <RenameField
              name={component.name}
              label="Component name"
              className="screens-insp-rename"
              onDone={(name) => {
                setRenaming(false);
                if (name && name !== component.name) {
                  onApply([{ op: "component", id: componentId, name }], "Rename component");
                }
              }}
            />
          ) : (
            <Tooltip label="Rename component">
              <button
                type="button"
                className="screens-insp-title"
                aria-label={`Rename ${component.name}`}
                onClick={() => setRenaming(true)}
              >
                {component.name}
              </button>
            </Tooltip>
          )}
          {!inWorkbench && (
            <Tooltip label="Show file design">
              <Button
                size="xs"
                variant="ghost"
                aria-label="Close component inspector"
                icon={<Glyph name="x" size={12} />}
                onClick={onBack}
              />
            </Tooltip>
          )}
        </div>
        <p className="screens-comp-insp-id">
          Local component · {componentId}
          {uses > 0 ? ` · ${uses === 1 ? "1 screen" : `${uses} screens`}` : ""}
        </p>
        {variant && variant.value !== variant.prop.default && (
          <div className="screens-comp-variant-pill" role="status">
            <Glyph name="layers-2" size={11} />
            <span>Variant · {variantLabel(variant.value)}</span>
          </div>
        )}
      </header>

      <section className="screens-insp-section" aria-label="Component layers">
        <div className="screens-insp-section-head">
          <h3 className="screens-insp-section-title">Layers</h3>
        </div>
        <ul className="screens-comp-layers">
          {allLayers.map(({ node, depth }) => (
            <li key={node.id}>
              <button
                type="button"
                className="screens-comp-layer-btn"
                aria-current={node.id === activeLayer ? "true" : undefined}
                style={{ paddingLeft: 6 + depth * 14 }}
                onClick={() => onSelectLayer(node.id)}
              >
                <Glyph name={layerGlyph(node)} size={12} className="screens-row-glyph" />
                <span className="screens-row-title">{layerName(node, components)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {props.length > 0 && (
        <section className="screens-insp-section" aria-label="Declared properties">
          <div className="screens-insp-section-head">
            <h3 className="screens-insp-section-title">Properties</h3>
          </div>
          <ul className="screens-comp-props-list">
            {props.map(([name, prop]) => (
              <li key={name} className="screens-comp-prop-item">
                <span className="screens-comp-prop-name">{name}</span>
                <span className="screens-comp-prop-desc">{propSummary(prop)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {target && (
        <div key={target.key}>
          <LayerHeader t={target} onDefault={() => undefined} />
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
        </div>
      )}
    </div>
  );
}
