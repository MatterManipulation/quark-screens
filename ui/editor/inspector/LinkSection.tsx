// Where the chosen layer leads: its links in plain words, each opening to its trigger and
// destination. While a state is shown a new or changed link is that state's own, as the
// model has it; Default's links show there marked, and only their destination changes.
import "./links.css";
import { MenuField, TextField } from "@matter/ui";
import { useId, useState } from "react";
import type { DesignFile, Link, Screen, Transition, Trigger } from "../../../src/model/types.js";
import { Glyph } from "../glyph.js";
import {
  addLinkOps,
  changeLinkOps,
  defaultAfter,
  describeLink,
  destinationOf,
  destinationOptions,
  destinationValue,
  freeTriggers,
  type LinkChange,
  type LinkRow,
  layerLinks,
  removeLinkOps,
} from "./links.js";
import { NumberField } from "./NumberField.js";
import { AddButton, RemoveButton, Row, Section } from "./parts.js";
import type { Apply } from "./target.js";
import { useDraft } from "./useDraft.js";

const triggerLabels: Record<Trigger, string> = {
  press: "On press",
  after: "After a time",
  event: "On an event",
};
const triggerGlyphs: Record<Trigger, string> = {
  press: "pointer",
  after: "timer",
  event: "zap",
};

const rowKey = (link: Pick<Link, "on" | "event" | "label">) =>
  `${link.on ?? "press"}|${link.event ?? ""}|${link.label ?? ""}`;

export function LinkSection({
  doc,
  screen,
  state,
  layer,
  apply,
}: {
  doc: DesignFile;
  screen: Screen;
  state: string | undefined;
  layer: string;
  apply: Apply;
}) {
  const rows = layerLinks(doc, screen.id, state, layer);
  const [open, setOpen] = useState<string | undefined>();
  const stateName = state ? screen.states?.find((item) => item.id === state)?.name : undefined;
  const free = freeTriggers(rows);
  const add = (on: Trigger) => {
    const ops = addLinkOps(doc, { screen: screen.id, state, layer }, on);
    const made = ops[0];
    if (!apply(ops, "Add link") && made?.op === "link") setOpen(rowKey(made));
  };
  const entries = free.map((on) => ({
    label: free.length === 1 ? `Add link ${triggerLabels[on].toLowerCase()}` : triggerLabels[on],
    onSelect: () => add(on),
  }));
  return (
    <Section title="Links" action={<AddButton label="Add link" entries={entries} />}>
      {rows.length > 0 && (
        <ul className="screens-links">
          {rows.map((row) => {
            const key = rowKey(row.link);
            return (
              <LinkItem
                key={key}
                doc={doc}
                row={row}
                rows={rows}
                state={state}
                stateName={stateName}
                open={open === key}
                onOpen={(next) => setOpen(next ? key : undefined)}
                onChange={(change, label) => {
                  const ops = changeLinkOps(doc, row, state, change);
                  if (!ops || apply(ops, label)) return;
                  const last = ops.at(-1);
                  if (last?.op === "link") setOpen(rowKey(last));
                }}
                onRemove={() => {
                  const ops = removeLinkOps(doc, row);
                  if (ops) apply(ops, "Remove link");
                }}
              />
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function LinkItem({
  doc,
  row,
  rows,
  state,
  stateName,
  open,
  onOpen,
  onChange,
  onRemove,
}: {
  doc: DesignFile;
  row: LinkRow;
  rows: readonly LinkRow[];
  state: string | undefined;
  stateName: string | undefined;
  open: boolean;
  onOpen: (open: boolean) => void;
  onChange: (change: LinkChange, label: string) => void;
  onRemove: () => void;
}) {
  const bodyId = useId();
  const { link, inherited } = row;
  const on = link.on ?? "press";
  const words = describeLink(doc, link);
  // A trigger another link of this layer holds would replace it; events go by name.
  const others = freeTriggers(rows.filter((item) => item !== row));
  const target = `${link.from.screen}/${state ?? ""}/${link.from.layer ?? ""}/${rowKey(link)}`;
  return (
    <li className="screens-link" data-open={open || undefined}>
      <div className="screens-link-head">
        <button
          type="button"
          className="screens-link-pick"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={inherited ? `${words}, from Default` : words}
          onClick={() => onOpen(!open)}
        >
          <Glyph name={triggerGlyphs[on]} size={12} className="screens-link-glyph" />
          <span className="screens-link-words">{words}</span>
          {inherited && <span className="screens-link-meta">Default</span>}
        </button>
        {!inherited && (
          <RemoveButton
            label={row.replacesDefault ? "Use Default's link" : "Remove link"}
            onPress={onRemove}
          />
        )}
      </div>
      {open && (
        <div className="screens-link-body" id={bodyId}>
          <Row label="When">
            <MenuField
              size="sm"
              label="When"
              className="screens-insp-menu"
              value={on}
              disabled={inherited}
              options={(["press", "after", "event"] as const).map((item) => ({
                value: item,
                label: triggerLabels[item],
                disabled: item !== on && !others.includes(item),
              }))}
              onChange={(next) => onChange({ on: next }, "Change link trigger")}
            />
          </Row>
          {on === "after" && (
            <NumberField
              label="Wait"
              name="Wait in seconds"
              value={link.after ?? defaultAfter}
              target={target}
              scale={0.001}
              min={0}
              max={600_000}
              clearable={false}
              after={<span className="screens-link-unit">s</span>}
              onCommit={(ms) =>
                typeof ms === "number" && onChange({ after: Math.round(ms) }, "Change link time")
              }
            />
          )}
          {on === "event" && (
            <EventName
              value={link.event ?? ""}
              target={target}
              disabled={inherited}
              taken={rows.filter((item) => item !== row).map((item) => item.link.event ?? "")}
              onCommit={(event) => onChange({ event }, "Rename link event")}
            />
          )}
          <Row label="Go to">
            <MenuField
              size="sm"
              label="Go to"
              className="screens-insp-menu"
              value={destinationValue(link.to)}
              options={destinationOptions(doc)}
              onChange={(next) => onChange({ to: destinationOf(next) }, "Change link destination")}
            />
          </Row>
          {link.to !== null && link.to !== "back" && (
            <Row label="Motion">
              <MenuField
                size="sm"
                label="Transition"
                className="screens-insp-menu"
                value={link.transition ?? ""}
                options={[
                  { value: "", label: "Auto" },
                  { value: "push", label: "Push" },
                  { value: "fade", label: "Fade" },
                  { value: "sheet", label: "Sheet" },
                  { value: "modal", label: "Modal" },
                  { value: "pop", label: "Pop" },
                  { value: "instant", label: "Instant" },
                ]}
                onChange={(next) =>
                  onChange(
                    { transition: next ? (next as Transition) : null },
                    "Change link transition",
                  )
                }
              />
            </Row>
          )}
          {inherited && stateName && (
            <p className="screens-insp-note">
              Set in Default. A new place applies to {stateName} only.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * The outside event's name, kept on Enter or leaving the field. An empty name, or one another
 * link of this layer answers already, is put back.
 */
function EventName({
  value,
  target,
  disabled,
  taken,
  onCommit,
}: {
  value: string;
  target: string;
  disabled: boolean;
  taken: readonly string[];
  onCommit: (event: string) => void;
}) {
  const id = useId();
  const draft = useDraft(value, target, (text) => {
    const name = [...text.trim()].slice(0, 60).join("");
    if (name && name !== value && !taken.includes(name)) onCommit(name);
  });
  return (
    <Row label="Event" htmlFor={id}>
      <TextField
        id={id}
        size="sm"
        className="screens-insp-text"
        value={draft.text}
        disabled={disabled}
        placeholder="Code read"
        spellCheck={false}
        onFocus={draft.onFocus}
        onBlur={draft.onBlur}
        onChange={(event) => draft.setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") draft.commit();
          if (event.key === "Escape") {
            event.stopPropagation();
            draft.revert();
            event.currentTarget.blur();
          }
        }}
      />
    </Row>
  );
}
