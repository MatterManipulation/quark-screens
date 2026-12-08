// Compare: what the picked option changes, now beside proposed. The proposed side is what
// Keep would make: the proposal merged over the file as it is now, each side drawing its
// own pictures. Screens first, each as two pictures; then components, each drawn alone at
// 1:1; then tokens, links, pictures, pages and the rest as rows. With one
// change (no named options) each part has a checkbox, and a part a chosen one needs shows
// what brings it.
import "./keep.css";
import { Button } from "@matter/ui";
import { screenById } from "../../../src/model/edit.js";
import { effectiveComponents } from "../../../src/model/library-view.js";
import type { DesignFile } from "../../../src/model/types.js";
import type { OptionWire, PartWire } from "../../../src/service.js";
import { Fitted } from "../../art/Fitted.js";
import { nameList } from "../../held/choices.js";
import { variantLabel } from "../components/model.js";
import { Check } from "./Check.js";
import { ComponentPair, changedVariant } from "./ComponentPair.js";
import { type AssetUrlOf, SideView } from "./SideView.js";
import type { PartsChoice } from "./useParts.js";
import { changedState, groupTitles, partSide } from "./values.js";

type Props = {
  readonly current: DesignFile;
  /** What Keep would make of the option over `current`. */
  readonly proposed: DesignFile;
  readonly option: OptionWire;
  readonly mode: string;
  readonly assetUrlOf: AssetUrlOf;
  readonly onGoTo: (screen: string) => void;
  /** The checklist, when the change can be kept part by part. */
  readonly choice?: PartsChoice;
};

function PartCheck({ part, choice }: { readonly part: PartWire; readonly choice: PartsChoice }) {
  const on = choice.chosen.has(part.id);
  return (
    <Check
      checked={on ? true : choice.brought.has(part.id) ? "mixed" : false}
      label={`Keep ${part.name}`}
      onChange={(next) => choice.toggle(part.id, next)}
    />
  );
}

/** "Comes with Pairing failed": why an unchecked part is kept anyway. */
function Brought({ part, choice }: { readonly part: PartWire; readonly choice?: PartsChoice }) {
  const by = choice?.brought.get(part.id);
  return by ? <span className="screens-keep-brought">Comes with {nameList(by)}</span> : null;
}

const changeWords: Readonly<Record<PartWire["change"], string | undefined>> = {
  added: "New",
  removed: "Removed",
  changed: undefined,
};

export function Compare({ current, proposed, option, mode, assetUrlOf, onGoTo, choice }: Props) {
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
        {screens.map((id) => {
          const before = screenById(current, id);
          const after = screenById(proposed, id);
          const part = screenPart.get(id);
          const name = after?.name ?? before?.name ?? id;
          const state = changedState(before, after);
          return (
            <li key={id} className="screens-compare-pair">
              <h3 className="screens-compare-name">
                {choice && part && <PartCheck part={part} choice={choice} />}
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
                {part && <Brought part={part} choice={choice} />}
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
            </li>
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
                    {choice && <PartCheck part={part} choice={choice} />}
                    <span className="screens-compare-component-name">{part.name}</span>
                    {changeWords[part.change] && (
                      <span className="screens-keep-tag">{changeWords[part.change]}</span>
                    )}
                    {variant && (
                      <span className="screens-keep-tag">{variantLabel(variant.value)}</span>
                    )}
                    <Brought part={part} choice={choice} />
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
                  {choice && <PartCheck part={part} choice={choice} />}
                  <span className="screens-keep-words">
                    <span className="screens-keep-title">{part.name}</span>
                    <Brought part={part} choice={choice} />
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
