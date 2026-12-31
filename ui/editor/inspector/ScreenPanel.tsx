// A screen with no layer picked: its name, device and size, its states (pick, add,
// rename, delete), the sample data it shows, its reference pictures and whether Try it starts here.
import { ActionMenu, Button, MenuField, RenameField, Tooltip, useActionMenu } from "@matter/ui";
import { useState } from "react";
import {
  type DesignFile,
  limits,
  type Screen,
  type ScreenState,
} from "../../../src/model/types.js";
import { Glyph } from "../glyph.js";
import { resizeScreenOps } from "../screen-acts.js";
import { StateLine } from "./LayerHeader.js";
import { NumberField } from "./NumberField.js";
import { AddButton, GlyphButton, Row, Section } from "./parts.js";
import { type Pictures, ReferenceSection } from "./ReferenceSection.js";
import { SampleSection } from "./SampleSection.js";
import type { Apply } from "./target.js";
import { UnderRow } from "./UnderRow.js";
import { deviceOf, devices, newStateId, newStateName } from "./values.js";

const deviceOptions = [
  ...devices.map((device) => ({
    value: device.id,
    label: device.label,
    description: `${device.w} × ${device.h === "hug" ? "content height" : device.h}`,
  })),
  { value: "custom", label: "Custom size" },
];

export function ScreenSize({
  doc,
  screen,
  apply,
}: {
  doc: DesignFile;
  screen: Screen;
  apply: Apply;
}) {
  /** Undo names how many screens change: some may be on another page. */
  const resize = (what: "width" | "device", size: Parameters<typeof resizeScreenOps>[2]) => {
    const ops = resizeScreenOps(doc, screen, size);
    const alone = what === "width" ? "Change screen width" : "Change device";
    apply(ops, ops.length > 1 ? `Change ${what} of ${ops.length} screens` : alone);
  };
  const device = deviceOf(screen.w, screen.h);
  const hug = screen.h === "hug";
  const key = `${screen.id}/size`;
  return (
    <>
      <Row label="Device">
        <MenuField
          size="sm"
          label="Device"
          className="screens-insp-menu screens-insp-wide"
          value={device}
          options={deviceOptions}
          onChange={(id) => {
            const next = devices.find((item) => item.id === id);
            if (next) resize("device", { w: next.w, h: next.h });
          }}
        />
      </Row>
      <Row label="Size">
        <div className="screens-insp-pair">
          <NumberField
            label="Screen width"
            handle="W"
            value={screen.w}
            target={key}
            min={120}
            max={4000}
            clearable={false}
            onCommit={(w) => typeof w === "number" && resize("width", { w })}
          />
          <NumberField
            label="Screen height"
            handle="H"
            value={hug ? undefined : screen.h}
            placeholder="Hug"
            target={key}
            min={120}
            max={limits.screenHeight}
            onCommit={(h) =>
              apply(
                [{ op: "screen", id: screen.id, h: typeof h === "number" ? h : "hug" }],
                "Change screen height",
              )
            }
          />
        </div>
        <GlyphButton
          label={hug ? "Fixed height" : "Grow with content"}
          glyph="move-vertical"
          pressed={hug}
          onPress={() =>
            apply([{ op: "screen", id: screen.id, h: hug ? 844 : "hug" }], "Change screen height")
          }
        />
      </Row>
    </>
  );
}

export function ScreenPanel({
  doc,
  screen,
  state,
  apply,
  pictures,
  onState,
}: {
  doc: DesignFile;
  screen: Screen;
  state: string | undefined;
  apply: Apply;
  pictures: Pictures;
  onState: (state: string | undefined) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const chosen = screen.states?.find((item) => item.id === state);
  const isStart = doc.start?.screen === screen.id;
  const modes = doc.tokens.modes;
  const addState = () => {
    const name = newStateName(screen);
    const id = newStateId(screen, name);
    if (!apply([{ op: "state", screen: screen.id, id, name }], "Add state")) onState(id);
  };
  return (
    <div className="screens-inspector">
      <header className="screens-insp-head">
        <div className="screens-insp-title-row">
          <span className="screens-insp-title-glyph" aria-hidden="true">
            <Glyph name={screen.w > 640 ? "app-window" : "smartphone"} size={14} />
          </span>
          {renaming ? (
            <RenameField
              name={screen.name}
              label="Screen name"
              className="screens-insp-rename"
              onDone={(name) => {
                setRenaming(false);
                if (name) apply([{ op: "screen", id: screen.id, name }], "Rename screen");
              }}
            />
          ) : (
            <Tooltip label="Rename screen">
              <button
                type="button"
                className="screens-insp-title"
                aria-label={`Rename ${screen.name}`}
                onClick={() => setRenaming(true)}
              >
                {screen.name}
              </button>
            </Tooltip>
          )}
        </div>
        <p className="screens-insp-kind">Screen</p>
        {chosen && <StateLine name={chosen.name} onDefault={() => onState(undefined)} />}
      </header>
      <Section title="Device">
        <ScreenSize doc={doc} screen={screen} apply={apply} />
        {modes.length > 1 && (
          <Row label="Mode">
            <MenuField
              size="sm"
              label="Mode"
              className="screens-insp-menu screens-insp-wide"
              value={screen.mode ?? ""}
              options={[
                { value: "", label: "As previewed" },
                ...modes.map((item) => ({ value: item, label: `Always ${item}` })),
              ]}
              onChange={(next) =>
                apply([{ op: "screen", id: screen.id, mode: next || null }], "Change screen mode")
              }
            />
          </Row>
        )}
        <UnderRow doc={doc} screen={screen} state={state} apply={apply} />
      </Section>
      <Section
        title="States"
        action={
          <AddButton label="Add state" entries={[{ label: "Add state", onSelect: addState }]} />
        }
      >
        <ul className="screens-insp-states">
          <StateRow name="Default" current={!state} onPick={() => onState(undefined)} />
          {(screen.states ?? []).map((item) => (
            <StateRow
              key={item.id}
              name={item.name}
              state={item}
              current={item.id === state}
              onPick={() => onState(item.id)}
              onRename={(name) =>
                apply([{ op: "state", screen: screen.id, id: item.id, name }], "Rename state")
              }
              onEnds={() =>
                apply(
                  [{ op: "state", screen: screen.id, id: item.id, ends: !item.ends }],
                  item.ends ? "Unmark ending" : "Mark as an ending",
                )
              }
              onDelete={() => {
                if (
                  !apply(
                    [{ op: "remove_state", screen: screen.id, id: item.id }],
                    "Delete state",
                  ) &&
                  item.id === state
                )
                  onState(undefined);
              }}
            />
          ))}
        </ul>
      </Section>
      <SampleSection doc={doc} screen={screen} state={state} apply={apply} />
      <ReferenceSection doc={doc} screen={screen} state={state} apply={apply} pictures={pictures} />
      <Section title="Try it">
        {isStart ? (
          <p className="screens-insp-note">Try it starts on this screen.</p>
        ) : (
          <Row label="Start">
            <Button
              size="sm"
              className="screens-insp-text-button"
              onClick={() => apply([{ op: "start", screen: screen.id }], "Start here")}
            >
              Start here
            </Button>
          </Row>
        )}
      </Section>
    </div>
  );
}

function StateRow({
  name,
  state,
  current,
  onPick,
  onRename,
  onEnds,
  onDelete,
}: {
  name: string;
  state?: ScreenState;
  current: boolean;
  onPick: () => void;
  onRename?: (name: string) => void;
  onEnds?: () => void;
  onDelete?: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const menu = useActionMenu({ disabled: !state });
  const label = `Actions for ${name}`;
  return (
    <li
      className="screens-insp-state-row"
      aria-current={current ? "true" : undefined}
      {...(state ? menu.target : {})}
    >
      {renaming && onRename ? (
        <RenameField
          name={name}
          label="State name"
          className="screens-insp-rename"
          onDone={(next) => {
            setRenaming(false);
            if (next) onRename(next);
          }}
        />
      ) : (
        <button
          type="button"
          className="screens-insp-state-pick"
          aria-pressed={current}
          onClick={onPick}
          onDoubleClick={() => onRename && setRenaming(true)}
        >
          <span className="screens-insp-state-name">{name}</span>
          {state?.ends && <span className="screens-insp-state-meta">Ending</span>}
        </button>
      )}
      {state && !renaming && (
        <>
          <Tooltip label={label}>
            <Button
              size="xs"
              className="screens-insp-row-more"
              icon={<Glyph name="ellipsis" size={12} />}
              aria-label={label}
              {...menu.button}
            />
          </Tooltip>
          <ActionMenu
            menu={menu}
            label={label}
            groups={[
              [
                { label: "Rename…", onSelect: () => setRenaming(true) },
                {
                  label: "Ends the journey",
                  pressed: state.ends === true,
                  onSelect: () => onEnds?.(),
                },
              ],
              [{ label: "Delete state", danger: true, onSelect: () => onDelete?.() }],
            ]}
          />
        </>
      )}
    </li>
  );
}
