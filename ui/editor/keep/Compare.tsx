// Compare: what a named option (or library update) changes, now beside proposed.
// The proposed side is what Keep would make: the proposal merged over the file as it is now,
// each side drawing its own pictures. Screens first, each as two pictures; then components,
// each drawn alone at 1:1; then tokens, links, pictures, pages and the rest as rows.
import "./keep.css";
import { Button } from "@matter/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { screenById } from "../../../src/model/edit.js";
import { effectiveComponents } from "../../../src/model/library-view.js";
import type { DesignFile } from "../../../src/model/types.js";
import type { OptionWire, PartWire } from "../../../src/service.js";
import { Fitted } from "../../art/Fitted.js";
import { Near } from "../../art/near.js";
import { variantLabel } from "../components/model.js";
import { ComponentPair, changedVariant } from "./ComponentPair.js";
import { type AssetUrlOf, SideView } from "./SideView.js";
import { changedState, groupTitles, partSide } from "./values.js";

/** An option as Compare draws it: its design comes as `proposed`. */
export type ComparedOption = Omit<OptionWire, "patch">;

type Props = {
  readonly current: DesignFile;
  /** What Keep would make of the option over `current`. */
  readonly proposed: DesignFile;
  readonly option: ComparedOption;
  readonly mode: string;
  readonly assetUrlOf: AssetUrlOf;
  readonly onGoTo: (screen: string) => void;
};

const changeWords: Readonly<Record<PartWire["change"], string | undefined>> = {
  added: "New",
  removed: "Removed",
  changed: undefined,
};

/** Pairs drawn as Compare opens, as many as a wide window shows, so none of them starts empty. */
const FIRST_PAIRS = 2;

/** A pair of the list: drawn once it nears the view, and only hidden while far from it again. */
function Pair({ first, children }: { readonly first: boolean; readonly children: ReactNode }) {
  const row = useRef<HTMLLIElement>(null);
  const [drawn, setDrawn] = useState(first || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const pair = row.current;
    if (!pair || typeof IntersectionObserver === "undefined") return;
    // Rooted at the scroller: a margin around the window wouldn't reach what it clips.
    const observer = new IntersectionObserver(
      (entries) => {
        const near = entries.at(-1)?.isIntersecting ?? true;
        pair.toggleAttribute("data-far", !near);
        if (near) setDrawn(true);
      },
      { root: pair.closest(".screens-compare"), rootMargin: "400px" },
    );
    observer.observe(pair);
    return () => observer.disconnect();
  }, []);
  return (
    <li ref={row} className="screens-compare-pair">
      <Near value={drawn}>{children}</Near>
    </li>
  );
}

export function Compare({ current, proposed, option, mode, assetUrlOf, onGoTo }: Props) {
  const parts = option.parts ?? [];
  const nowUrl = assetUrlOf(current);
  const proposedUrl = assetUrlOf(proposed);
  const screenPart = new Map(
    parts.filter((part) => part.kind === "screen").map((part) => [part.id.slice(7), part]),
  );
  // Components are drawn, not listed: each as Now beside Proposed at 1:1.
  const componentParts = parts.filter((part) => part.kind === "component");
  const groups = (Object.keys(groupTitles) as (keyof typeof groupTitles)[])
    .filter((kind) => kind !== "component")
    .map((kind) => ({ kind, items: parts.filter((part) => part.kind === kind) }))
    .filter((group) => group.items.length > 0);
  const screens = [
    ...option.screens,
    ...[...screenPart.keys()].filter((id) => !option.screens.includes(id)),
  ];
  return (
    <section className="screens-compare" aria-label="Compare">
      <div className="screens-compare-head">
        <span>Now</span>
        <span>{option.name || "Proposed"}</span>
      </div>
      {screens.length === 0 && componentParts.length === 0 && groups.length === 0 && (
        <p className="screens-compare-absent">No screens or items changed in this update.</p>
      )}
      <ul className="screens-compare-list">
        {screens.map((id, index) => {
          const before = screenById(current, id);
          const after = screenById(proposed, id);
          const part = screenPart.get(id);
          const name = after?.name ?? before?.name ?? id;
          const state = changedState(before, after);
          return (
            <Pair key={id} first={index < FIRST_PAIRS}>
              <h3 className="screens-compare-name">
                {/* The board shows your design: a screen only the option has isn't there yet. */}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!before || !after}
                  onClick={() => onGoTo(id)}
                >
                  {name}
                </Button>
                {part && changeWords[part.change] && (
                  <span className="screens-keep-tag">{changeWords[part.change]}</span>
                )}
                {!part && <span className="screens-keep-brought">Changes through a component</span>}
                {state && <span className="screens-keep-tag">{state.name}</span>}
              </h3>
              <div className="screens-compare-sides">
                {before ? (
                  <Fitted
                    file={current}
                    screen={before}
                    state={state?.id}
                    mode={mode}
                    assetUrl={nowUrl}
                    liveMotion
                  />
                ) : (
                  <p className="screens-compare-absent">New in this change</p>
                )}
                {after ? (
                  <Fitted
                    key={`${option.name}/${id}`}
                    file={proposed}
                    screen={after}
                    state={state?.id}
                    mode={mode}
                    assetUrl={proposedUrl}
                    liveMotion
                  />
                ) : (
                  <p className="screens-compare-absent">Removed in this change</p>
                )}
              </div>
            </Pair>
          );
        })}
      </ul>
      {componentParts.length > 0 && (
        <section className="screens-keep-group" aria-label={groupTitles.component}>
          <h3 className="screens-keep-group-title">{groupTitles.component}</h3>
          <ul className="screens-compare-list">
            {componentParts.map((part) => {
              const componentId = part.id.slice("component:".length);
              const variant = changedVariant(
                effectiveComponents(current)?.[componentId],
                effectiveComponents(proposed)?.[componentId],
              );
              return (
                <li key={part.id} className="screens-compare-pair" data-kind="component">
                  <h3 className="screens-compare-name">
                    <span className="screens-compare-component-name">{part.name}</span>
                    {changeWords[part.change] && (
                      <span className="screens-keep-tag">{changeWords[part.change]}</span>
                    )}
                    {variant && (
                      <span className="screens-keep-tag">{variantLabel(variant.value)}</span>
                    )}
                  </h3>
                  <ComponentPair
                    componentId={componentId}
                    current={current}
                    proposed={proposed}
                    mode={mode}
                    nowUrl={nowUrl}
                    proposedUrl={proposedUrl}
                    proposedKey={`${option.name}/${part.id}`}
                    {...(variant && { variant })}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {groups.map((group) => (
        <section
          key={group.kind}
          className="screens-keep-group"
          aria-label={groupTitles[group.kind]}
        >
          <h3 className="screens-keep-group-title">{groupTitles[group.kind]}</h3>
          <ul className="screens-keep-rows">
            {group.items.map((part) => (
              <li key={part.id} className="screens-keep-row" data-kind={part.kind}>
                <span className="screens-keep-name">
                  <span className="screens-keep-words">
                    <span className="screens-keep-title">{part.name}</span>
                  </span>
                  {changeWords[part.change] && (
                    <span className="screens-keep-tag">{changeWords[part.change]}</span>
                  )}
                </span>
                <SideView
                  side={partSide(current, part.id, mode)}
                  doc={current}
                  mode={mode}
                  assetUrlOf={assetUrlOf}
                />
                <SideView
                  side={partSide(proposed, part.id, mode)}
                  doc={proposed}
                  mode={mode}
                  assetUrlOf={assetUrlOf}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
