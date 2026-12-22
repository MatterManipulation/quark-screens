// The Component Workbench's prop controls: the floating State Dock (Edit) and the Try strip.
// Both change the same live values; the specimen updates in place.
import { Button, MenuField, Switch, TextField } from "@matter/ui";
import type { Component, Prop, PropValue } from "../../../src/model/types.js";
import { type InteractiveProp, type VariantProp, variantLabel } from "./model.js";

type Values = Readonly<Record<string, PropValue>>;
type OnValue = (name: string, value: PropValue) => void;

/** More options than this show as a menu rather than segments. */
const MAX_SEGMENTS = 6;

const readout = (value: number) => String(Math.round(value * 100) / 100);

/** A prop's live value: the one tried, else its default. */
export function liveValue(values: Values, name: string, prop: Prop): PropValue | undefined {
  if (prop.kind === "slot") return undefined;
  const own = values[name];
  if (prop.kind === "toggle") return typeof own === "boolean" ? own : prop.default;
  if (prop.kind === "number") return typeof own === "number" ? own : prop.default;
  if (prop.kind === "variant")
    return typeof own === "string" && prop.options.includes(own) ? own : prop.default;
  return typeof own === "string" ? own : prop.default;
}

function VariantPicker({
  label,
  options,
  value,
  numbered = false,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly string[];
  readonly value: string;
  /** Show 1–9 key hints. */
  readonly numbered?: boolean;
  readonly onChange: (value: string) => void;
}) {
  if (options.length > MAX_SEGMENTS)
    return (
      <MenuField
        size="xs"
        label={variantLabel(label)}
        className="screens-bench-menu"
        value={value}
        options={options.map((option, index) => ({
          value: option,
          label: variantLabel(option),
          ...(numbered && index < 9 && { description: `Key ${index + 1}` }),
        }))}
        onChange={onChange}
      />
    );
  return (
    <fieldset className="screens-bench-segments" aria-label={variantLabel(label)}>
      {options.map((option, index) => (
        <button
          key={option}
          type="button"
          className="screens-bench-segment"
          aria-pressed={option === value}
          title={numbered && index < 9 ? `${variantLabel(option)} (${index + 1})` : undefined}
          onClick={() => onChange(option)}
        >
          {numbered && index < 9 && (
            <span className="screens-bench-key" aria-hidden="true">
              {index + 1}
            </span>
          )}
          {variantLabel(option)}
        </button>
      ))}
    </fieldset>
  );
}

function NumberSlider({
  name,
  min,
  max,
  step,
  value,
  onChange,
}: {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly onChange: (value: number) => void;
}) {
  return (
    <label className="screens-bench-slider">
      <span className="screens-bench-control-name">{variantLabel(name)}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step ?? (max - min > 10 ? 1 : 0.01)}
        value={value}
        aria-label={variantLabel(name)}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <output className="screens-bench-readout">{readout(value)}</output>
    </label>
  );
}

function ToggleChip({
  name,
  on,
  onChange,
}: {
  readonly name: string;
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="screens-bench-toggle"
      aria-pressed={on}
      onClick={() => onChange(!on)}
    >
      <span className="screens-bench-toggle-dot" aria-hidden="true" />
      {variantLabel(name)}
    </button>
  );
}

/** The floating dock under the plate: primary states (1–9), All states (A), secondary props. */
export function StateDock({
  primary,
  secondary,
  values,
  allStates,
  onValue,
  onAllStates,
}: {
  readonly primary: VariantProp | undefined;
  readonly secondary: readonly InteractiveProp[];
  readonly values: Values;
  readonly allStates: boolean;
  readonly onValue: OnValue;
  readonly onAllStates: (on: boolean) => void;
}) {
  if (!primary && secondary.length === 0) return null;
  const current =
    primary &&
    (typeof values[primary.name] === "string" &&
    primary.options.includes(values[primary.name] as string)
      ? (values[primary.name] as string)
      : primary.default);
  return (
    <div className="screens-bench-dock" role="toolbar" aria-label="States and properties">
      {primary && current !== undefined && (
        <>
          <span className="screens-bench-control-name">{variantLabel(primary.name)}</span>
          {!allStates && (
            <>
              <VariantPicker
                label={primary.name}
                options={primary.options}
                value={current}
                numbered
                onChange={(next) => onValue(primary.name, next)}
              />
              <span className="screens-bench-rule" aria-hidden="true" />
            </>
          )}
          <button
            type="button"
            className="screens-bench-segment"
            aria-pressed={allStates}
            title="All states (A)"
            onClick={() => onAllStates(!allStates)}
          >
            <span className="screens-bench-key" aria-hidden="true">
              A
            </span>
            All states
          </button>
        </>
      )}
      {primary && secondary.length > 0 && (
        <span className="screens-bench-rule" aria-hidden="true" />
      )}
      {secondary.map((prop) => {
        if (prop.kind === "toggle") {
          const own = values[prop.name];
          return (
            <ToggleChip
              key={prop.name}
              name={prop.name}
              on={typeof own === "boolean" ? own : prop.default}
              onChange={(on) => onValue(prop.name, on)}
            />
          );
        }
        if (prop.kind === "number") {
          const own = values[prop.name];
          return (
            <NumberSlider
              key={prop.name}
              name={prop.name}
              min={prop.min}
              max={prop.max}
              {...(prop.step !== undefined && { step: prop.step })}
              value={typeof own === "number" ? own : prop.default}
              onChange={(next) => onValue(prop.name, next)}
            />
          );
        }
        const own = values[prop.name];
        return (
          <span key={prop.name} className="screens-bench-group">
            <span className="screens-bench-control-name">{variantLabel(prop.name)}</span>
            <VariantPicker
              label={prop.name}
              options={prop.options}
              value={typeof own === "string" && prop.options.includes(own) ? own : prop.default}
              onChange={(next) => onValue(prop.name, next)}
            />
          </span>
        );
      })}
    </div>
  );
}

function TryRow({
  name,
  prop,
  value,
  onValue,
}: {
  readonly name: string;
  readonly prop: Exclude<Prop, { kind: "slot" }>;
  readonly value: PropValue | undefined;
  readonly onValue: OnValue;
}) {
  switch (prop.kind) {
    case "toggle":
      return (
        <div className="screens-bench-try-switch">
          <span className="screens-bench-control-name">{variantLabel(name)}</span>
          <Switch
            label={variantLabel(name)}
            checked={value === true}
            onChange={(on) => onValue(name, on)}
          />
        </div>
      );
    case "number":
      return (
        <NumberSlider
          name={name}
          min={prop.min}
          max={prop.max}
          {...(prop.step !== undefined && { step: prop.step })}
          value={typeof value === "number" ? value : prop.default}
          onChange={(next) => onValue(name, next)}
        />
      );
    case "variant":
      return (
        <div className="screens-bench-try-field">
          <span className="screens-bench-control-name">{variantLabel(name)}</span>
          <VariantPicker
            label={name}
            options={prop.options}
            value={typeof value === "string" ? value : prop.default}
            onChange={(next) => onValue(name, next)}
          />
        </div>
      );
    default:
      return (
        <label className="screens-bench-try-field">
          <span className="screens-bench-control-name">
            {variantLabel(name)}
            {prop.kind === "icon" && <span className="screens-bench-hint"> · icon</span>}
          </span>
          <TextField
            size="sm"
            mono={prop.kind === "icon"}
            value={typeof value === "string" ? value : prop.default}
            onChange={(event) => onValue(name, event.currentTarget.value)}
          />
        </label>
      );
  }
}

/** Try mode's strip: every prop the component takes, live, with Reset back to the defaults. */
export function TryStrip({
  component,
  values,
  onValue,
  onReset,
}: {
  readonly component: Component;
  readonly values: Values;
  readonly onValue: OnValue;
  readonly onReset: () => void;
}) {
  const rows = Object.entries(component.props ?? {}).filter(
    (entry): entry is [string, Exclude<Prop, { kind: "slot" }>] => entry[1].kind !== "slot",
  );
  return (
    <aside className="screens-bench-try" aria-label="Try properties">
      <header className="screens-bench-try-head">
        <span className="screens-bench-try-title">Try</span>
        <Button
          size="xs"
          variant="ghost"
          disabled={Object.keys(values).length === 0}
          onClick={onReset}
        >
          Reset
        </Button>
      </header>
      {rows.length === 0 ? (
        <p className="screens-bench-try-empty">{component.name} has no properties to try.</p>
      ) : (
        rows.map(([name, prop]) => (
          <TryRow
            key={name}
            name={name}
            prop={prop}
            value={liveValue(values, name, prop)}
            onValue={onValue}
          />
        ))
      )}
    </aside>
  );
}
