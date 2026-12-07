// Interactive controls on the Components Sheet: a number slider chip (component `number` props
// and motion `number` params) and a motion's params as chips, sliders and toggles.
import type { MotionParam, MotionParamValue } from "../../../src/model/types.js";

const cap = (text: string) => (text ? text[0]?.toUpperCase() + text.slice(1) : text);

/** Room a number readout takes: two decimals at most, no trailing zeros. */
const readout = (value: number) => String(Math.round(value * 100) / 100);

export function NumberChip({
  name,
  min,
  max,
  step,
  value,
  onValue,
}: {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly onValue: (value: number) => void;
}) {
  return (
    <label className="screens-prop-chip screens-prop-slider">
      <span className="screens-prop-chip-label">{cap(name)}</span>
      <input
        type="range"
        className="screens-prop-range"
        min={min}
        max={max}
        step={step ?? (max - min > 10 ? 1 : 0.01)}
        value={value}
        aria-label={cap(name)}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => onValue(Number(event.currentTarget.value))}
      />
      <span className="screens-prop-chip-val">{readout(value)}</span>
    </label>
  );
}

/** A motion's params: choice options as chips, numbers as sliders, toggles as toggle chips. */
export function ParamControls({
  label,
  params,
  values,
  onValue,
}: {
  readonly label: string;
  readonly params: Readonly<Record<string, MotionParam>>;
  readonly values: Readonly<Record<string, MotionParamValue>>;
  readonly onValue: (name: string, value: MotionParamValue) => void;
}) {
  const entries = Object.entries(params);
  if (!entries.length) return null;
  return (
    <fieldset className="screens-comp-chips" aria-label={label}>
      {entries.map(([name, param]) => {
        const value = values[name] ?? param.default;
        if (param.kind === "number")
          return (
            <NumberChip
              key={name}
              name={name}
              min={param.min}
              max={param.max}
              {...(param.step !== undefined && { step: param.step })}
              value={typeof value === "number" ? value : param.default}
              onValue={(next) => onValue(name, next)}
            />
          );
        if (param.kind === "toggle") {
          const on = typeof value === "boolean" ? value : param.default;
          return (
            <button
              key={name}
              type="button"
              className="screens-prop-chip"
              aria-pressed={on}
              onClick={() => onValue(name, !on)}
            >
              <span className="screens-prop-chip-dot" aria-hidden="true" />
              <span className="screens-prop-chip-val">{cap(name)}</span>
            </button>
          );
        }
        return (
          <fieldset key={name} className="screens-param-choice" aria-label={cap(name)}>
            {param.options.map((option) => (
              <button
                key={option}
                type="button"
                className="screens-prop-chip"
                aria-pressed={option === value}
                onClick={() => onValue(name, option)}
              >
                <span className="screens-prop-chip-val">{cap(option)}</span>
              </button>
            ))}
          </fieldset>
        );
      })}
    </fieldset>
  );
}
