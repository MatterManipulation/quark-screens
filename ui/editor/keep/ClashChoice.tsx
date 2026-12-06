// Keep met the person's own later changes: each clash shows yours and the proposal's side by
// side, and the person picks one per item. Keep then takes the proposal's where picked and
// leaves yours where picked; either way the item is settled.
import "./keep.css";
import { Button, ModalBackdrop, ModalPanel } from "@matter/ui";
import { useState } from "react";
import type { DesignFile } from "../../../src/model/types.js";
import type { PartWire } from "../../../src/service.js";
import { type AssetUrlOf, SideView } from "./SideView.js";
import { clashHeading, partSide, splitPart } from "./values.js";

type Props = {
  /** Clashing part IDs, as Keep named them. */
  readonly clashes: readonly string[];
  /** Plain-word clash names, parallel to `clashes`. */
  readonly names?: readonly string[];
  readonly parts: readonly PartWire[];
  readonly current: DesignFile;
  readonly proposed: DesignFile;
  readonly mode: string;
  readonly assetUrlOf: AssetUrlOf;
  readonly busy: boolean;
  readonly onCancel: () => void;
  /** Keep, with the clashing parts the person keeps their own version of. */
  readonly onKeep: (mine: readonly string[]) => void;
};

export function ClashChoice(props: Props) {
  const { clashes, names, parts, current, proposed, mode, assetUrlOf, busy, onCancel, onKeep } =
    props;
  // Keep means taking the proposal, so each item starts on the proposal's; both are in view.
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  const pick = (id: string, yours: boolean) =>
    setMine((last) => {
      const next = new Set(last);
      if (yours) next.add(id);
      else next.delete(id);
      return next;
    });
  const title = `You both changed ${clashes.length > 1 ? "these" : "this"}`;
  return (
    <ModalBackdrop onClose={onCancel}>
      <ModalPanel aria-label={title} width="medium">
        <div className="screens-dialog screens-clash-choice">
          <h2>{title}</h2>
          <p className="screens-clash-lead">
            {clashes.length > 1
              ? "Pick the version to keep for each."
              : "Pick the version to keep."}
          </p>
          <ul className="screens-clash-list">
            {clashes.map((id, index) => {
              const name = clashHeading(id, current, proposed, parts, names?.[index]);
              const kind = splitPart(id).kind;
              const yours = mine.has(id);
              return (
                <li key={id} className="screens-clash-item" data-kind={kind}>
                  <h3 className="screens-clash-name">{name}</h3>
                  <fieldset className="screens-clash-sides" aria-label={name}>
                    {[true, false].map((side) => (
                      <label key={String(side)} className="screens-clash-side">
                        <span className="screens-clash-side-label">
                          <input
                            type="radio"
                            name={id}
                            checked={yours === side}
                            onChange={() => pick(id, side)}
                          />
                          {side ? "Yours" : "The agent's"}
                        </span>
                        <SideView
                          side={partSide(
                            side ? current : proposed,
                            id,
                            mode,
                            side ? proposed : current,
                          )}
                          doc={side ? current : proposed}
                          mode={mode}
                          assetUrlOf={assetUrlOf}
                        />
                      </label>
                    ))}
                  </fieldset>
                </li>
              );
            })}
          </ul>
          <div className="screens-dialog-actions">
            <Button onClick={onCancel}>Cancel</Button>
            <Button variant="primary" busy={busy} onClick={() => onKeep([...mine])}>
              Keep
            </Button>
          </div>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
