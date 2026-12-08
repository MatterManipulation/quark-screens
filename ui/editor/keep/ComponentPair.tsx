// A changed component in Compare: Now beside Proposed, each drawn alone at 1:1 as the
// Workbench draws it, so three directions for a Composer read side by side even in a Design
// System file with no screens.
import { type CSSProperties, useMemo } from "react";
import { effectiveComponents, withLibraries } from "../../../src/model/library-view.js";
import type { Component, DesignFile, PropValue } from "../../../src/model/types.js";
import { Art } from "../../art/Art.js";
import { stageVars } from "../components/model.js";
import {
  resolvedComponentRoot,
  workbenchArtWidth,
  workbenchScreen,
} from "../components/workbench-model.js";

/** The host width a fill-width component is drawn at in Compare's half-width sides. */
export const COMPARE_HOST_WIDTH = 360;

export type ChangedVariant = {
  readonly prop: string;
  readonly value: string;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The non-default variant worth drawing for a component both sides have: undefined when Default
 * itself already differs, else the first non-default variant option whose delta or presence differs.
 */
export function changedVariant(
  before: Component | undefined,
  after: Component | undefined,
): ChangedVariant | undefined {
  if (!before || !after) return undefined;
  if (!same(resolvedComponentRoot(before, {}), resolvedComponentRoot(after, {}))) return undefined;
  for (const [propName, afterProp] of Object.entries(after.props ?? {})) {
    if (afterProp.kind !== "variant") continue;
    const beforeProp = before.props?.[propName];
    const beforeDeltas = beforeProp?.kind === "variant" ? beforeProp.deltas : undefined;
    const afterDeltas = afterProp.deltas;
    for (const option of afterProp.options) {
      if (option === afterProp.default) continue;
      const hadOption = beforeProp?.kind === "variant" && beforeProp.options.includes(option);
      if (!hadOption || !same(beforeDeltas?.[option], afterDeltas?.[option])) {
        return { prop: propName, value: option };
      }
    }
  }
  for (const [propName, beforeProp] of Object.entries(before.props ?? {})) {
    if (beforeProp.kind !== "variant") continue;
    const afterProp = after.props?.[propName];
    for (const option of beforeProp.options) {
      if (option === beforeProp.default) continue;
      if (afterProp?.kind !== "variant" || !afterProp.options.includes(option)) {
        return { prop: propName, value: option };
      }
    }
  }
  return undefined;
}

function Specimen({
  doc,
  componentId,
  props,
  mode,
  assetUrl,
  absent,
}: {
  readonly doc: DesignFile;
  readonly componentId: string;
  readonly props: Readonly<Record<string, PropValue>>;
  readonly mode: string;
  readonly assetUrl: (id: string) => string | undefined;
  readonly absent: string;
}) {
  const view = useMemo(() => withLibraries(doc), [doc]);
  const surface: "light" | "dark" = mode.toLowerCase().includes("dark") ? "dark" : "light";
  const vars = useMemo(() => stageVars(view, surface) as CSSProperties, [view, surface]);
  // Kept while the side's document holds: Art is memoised, so ticking a part never redraws it.
  const screen = useMemo(
    () => workbenchScreen(view, componentId, props, COMPARE_HOST_WIDTH),
    [view, componentId, props],
  );
  const artWidth = useMemo(
    () => workbenchArtWidth(view, componentId, props, COMPARE_HOST_WIDTH),
    [view, componentId, props],
  );
  if (!view.components?.[componentId]) return <p className="screens-compare-absent">{absent}</p>;
  return (
    <div className="screens-compare-specimen" data-surface={surface} style={vars}>
      <Art
        file={view}
        screen={screen}
        {...(artWidth !== undefined && { width: artWidth })}
        mode={mode}
        assetUrl={assetUrl}
        still
        liveMotion
        specimen
        inert
      />
    </div>
  );
}

export function ComponentPair({
  componentId,
  current,
  proposed,
  mode,
  nowUrl,
  proposedUrl,
  proposedKey,
  variant,
}: {
  readonly componentId: string;
  readonly current: DesignFile;
  readonly proposed: DesignFile;
  readonly mode: string;
  readonly nowUrl: (id: string) => string | undefined;
  readonly proposedUrl: (id: string) => string | undefined;
  /** Remounts the proposed side when another option is picked. */
  readonly proposedKey: string;
  /** Explicit variant to preview (else auto-detected when only a non-default variant changed). */
  readonly variant?: ChangedVariant;
}) {
  const shownVariant = useMemo(
    () =>
      variant ??
      changedVariant(
        effectiveComponents(current)?.[componentId],
        effectiveComponents(proposed)?.[componentId],
      ),
    [variant, current, proposed, componentId],
  );
  const props = useMemo<Readonly<Record<string, PropValue>>>(
    () => (shownVariant ? { [shownVariant.prop]: shownVariant.value } : {}),
    [shownVariant],
  );
  return (
    <div
      className="screens-compare-sides screens-compare-specimens"
      data-variant={shownVariant?.value}
    >
      <Specimen
        doc={current}
        componentId={componentId}
        props={props}
        mode={mode}
        assetUrl={nowUrl}
        absent="New in this change"
      />
      <Specimen
        key={proposedKey}
        doc={proposed}
        componentId={componentId}
        props={props}
        mode={mode}
        assetUrl={proposedUrl}
        absent="Removed in this change"
      />
    </div>
  );
}
