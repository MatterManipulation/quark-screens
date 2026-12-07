// What a layer holds: its words, icon, picture, a field's placeholder and value, a
// progress bar's value, and the name assistive technology reads for it.
import { MenuField, Switch, TextAreaField, TextField } from "@matter/ui";
import { useId } from "react";
import { typeNewline } from "../newline.js";
import { ColorField } from "./ColorField.js";
import { IconPicker } from "./IconPicker.js";
import { NumberField } from "./NumberField.js";
import { PictureField } from "./PictureField.js";
import { RemoveButton, Row, Section } from "./parts.js";
import type { Pictures } from "./ReferenceSection.js";
import type { Target } from "./target.js";
import { typingPause, useDraft } from "./useDraft.js";
import { isMixed } from "./values.js";

function primarySeriesText(series: unknown): string {
  if (!Array.isArray(series) || series.length === 0) return "";
  if (typeof series[0] === "number") return series.join(", ");
  const first = series[0] as { readonly values?: readonly number[] } | undefined;
  return Array.isArray(first?.values) ? first.values.join(", ") : "";
}

function ChartFields({ t }: { t: Target }) {
  const kind = isMixed(t.get("chart")) ? "line" : String(t.get("chart") ?? "line");
  const curve = isMixed(t.get("curve")) ? "smooth" : String(t.get("curve") ?? "smooth");
  const rawSeries = t.get("series");
  const rawLabels = t.get("labels");
  const seriesDraft = useDraft(
    isMixed(rawSeries) ? "" : primarySeriesText(rawSeries),
    `${t.key}/series`,
    (text) => {
      const tokens = text
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!tokens.length || tokens.some((s) => !/^-?(?:\d+\.?\d*|\.\d+)$/.test(s))) return;
      const nums = tokens.map(Number).slice(0, 60);
      if (nums.some((n) => !Number.isFinite(n))) return;
      t.setEach((node) => {
        const own = node.series;
        if (Array.isArray(own) && own.length > 0 && typeof own[0] === "object") {
          return {
            series: own.map((entry, idx) =>
              idx === 0 && entry && typeof entry === "object" ? { ...entry, values: nums } : entry,
            ),
          };
        }
        return { series: nums };
      }, "Change chart data");
    },
  );
  const labelsDraft = useDraft(
    isMixed(rawLabels) || !Array.isArray(rawLabels) ? "" : rawLabels.join(", "),
    `${t.key}/labels`,
    (text) => {
      const parts = text
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 60);
      t.set({ labels: parts.length ? parts : null }, "Change chart labels");
    },
  );
  const showCurve = kind === "line" || kind === "area" || kind === "sparkline";
  const showGrid = kind === "line" || kind === "area" || kind === "bar";
  const showLabels = kind === "line" || kind === "area" || kind === "bar";
  const showStroke = kind !== "bar";
  const gridOn = t.get("grid") !== undefined ? t.get("grid") === true : kind !== "sparkline";

  return (
    <>
      <Row label="Chart" changed={t.changed.has("chart")}>
        <MenuField
          size="sm"
          label="Chart type"
          className="screens-insp-menu screens-insp-wide"
          value={kind}
          options={[
            { value: "line", label: "Line" },
            { value: "area", label: "Area" },
            { value: "bar", label: "Bar" },
            { value: "donut", label: "Donut" },
            { value: "sparkline", label: "Sparkline" },
          ]}
          onChange={(chart) => t.set({ chart }, "Change chart type")}
        />
      </Row>
      {showCurve && (
        <Row label="Curve" changed={t.changed.has("curve")}>
          <MenuField
            size="sm"
            label="Curve"
            className="screens-insp-menu screens-insp-wide"
            value={curve}
            options={[
              { value: "smooth", label: "Smooth" },
              { value: "linear", label: "Linear" },
              { value: "step", label: "Step" },
            ]}
            onChange={(next) => t.set({ curve: next === "smooth" ? null : next }, "Change curve")}
          />
        </Row>
      )}
      <Row label="Data" changed={t.changed.has("series")}>
        <TextField
          size="sm"
          mono
          className="screens-insp-text"
          aria-label="Chart data values"
          placeholder="24, 38, 31, 48, 42, 64"
          value={seriesDraft.text}
          onFocus={seriesDraft.onFocus}
          onBlur={seriesDraft.onBlur}
          onChange={(event) => seriesDraft.setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") seriesDraft.commit();
            if (event.key === "Escape") {
              event.stopPropagation();
              seriesDraft.revert();
            }
          }}
        />
      </Row>
      {showLabels && (
        <Row label="Labels" changed={t.changed.has("labels")}>
          <TextField
            size="sm"
            className="screens-insp-text"
            aria-label="Chart axis labels"
            placeholder="Jan, Feb, Mar, Apr, May, Jun"
            value={labelsDraft.text}
            onFocus={labelsDraft.onFocus}
            onBlur={labelsDraft.onBlur}
            onChange={(event) => labelsDraft.setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") labelsDraft.commit();
              if (event.key === "Escape") {
                event.stopPropagation();
                labelsDraft.revert();
              }
            }}
          />
        </Row>
      )}
      {showGrid && (
        <Row label="Grid" changed={t.changed.has("grid")}>
          <Switch
            label="Grid lines"
            checked={gridOn}
            onChange={(on) => t.set({ grid: on }, "Toggle grid lines")}
          />
        </Row>
      )}
      {showStroke && (
        <NumberField
          label={kind === "donut" ? "Ring width" : "Line weight"}
          value={t.get("strokeW")}
          target={t.key}
          placeholder={kind === "donut" ? "14" : "2"}
          min={1}
          max={24}
          step={0.5}
          changed={t.changed.has("strokeW")}
          onCommit={(strokeW) => t.set({ strokeW }, "Change chart stroke width")}
        />
      )}
    </>
  );
}

/** Words in a field: kept once the typing rests, on leaving it, and on Enter, so nothing
 * typed waits on a blur; one run of typing is one Undo step. The text's box takes Enter and
 * Shift+Enter as new lines and grows with them; Ctrl or Cmd+Enter keeps what was typed. */
function Words({
  t,
  name,
  label,
  multiline,
  placeholder,
}: {
  t: Target;
  name: "text" | "placeholder" | "value" | "label" | "remember" | "shows" | "prompt";
  label: string;
  multiline?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const value = t.get(name);
  const draft = useDraft(
    typeof value === "string" ? value : "",
    t.key,
    (text, session) => {
      t.set(
        { [name]: text === "" && name !== "text" ? null : text },
        `Change ${label.toLowerCase()}`,
        `${t.key}/${name}/${session}`,
      );
    },
    { pause: typingPause },
  );
  const common = {
    id,
    className: "screens-insp-text",
    spellCheck: name === "text",
    maxLength: 4000,
    value: draft.text,
    placeholder: isMixed(value) ? "Mixed" : placeholder,
    onFocus: draft.onFocus,
    onBlur: draft.onBlur,
  };
  const field = multiline ? (
    <TextAreaField
      {...common}
      rows={2}
      onChange={(event) => draft.setText(event.target.value)}
      onKeyDown={(event) => {
        // A new line is the box's own: nothing around it takes the key.
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          event.preventDefault();
          if (event.metaKey || event.ctrlKey) draft.commit();
          else draft.setText(typeNewline(event.currentTarget));
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          draft.revert();
          event.currentTarget.blur();
        }
      }}
    />
  ) : (
    <TextField
      {...common}
      size="sm"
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
  );
  return multiline ? (
    <div className="screens-insp-block" data-changed={t.changed.has(name) || undefined}>
      <label className="screens-insp-label" htmlFor={id}>
        {label}
      </label>
      {field}
    </div>
  ) : (
    <Row label={label} htmlFor={id} changed={t.changed.has(name)}>
      {field}
    </Row>
  );
}

function progressOf(value: unknown): unknown {
  if (isMixed(value) || value === undefined) return value;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function SegmentedFields({ t }: { t: Target }) {
  const rawLabels = t.get("labels");
  const opts =
    !isMixed(rawLabels) && Array.isArray(rawLabels)
      ? rawLabels.filter((l): l is string => typeof l === "string")
      : ["First", "Second"];
  const labelsDraft = useDraft(
    isMixed(rawLabels) ? "" : opts.join(", "),
    `${t.key}/seg-labels`,
    (text) => {
      const next = text
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      if (next.length >= 2) t.set({ labels: next }, "Change tabs");
    },
  );
  const rawVal = t.get("value");
  const current =
    !isMixed(rawVal) && typeof rawVal === "string" && opts.includes(rawVal)
      ? rawVal
      : (opts[0] ?? "");
  return (
    <>
      <Row label="Tabs" changed={t.changed.has("labels")}>
        <TextField
          size="sm"
          className="screens-insp-text"
          aria-label="Segmented tab labels"
          placeholder="Overview, Activity, Settings"
          value={labelsDraft.text}
          onFocus={labelsDraft.onFocus}
          onBlur={labelsDraft.onBlur}
          onChange={(event) => labelsDraft.setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") labelsDraft.commit();
            if (event.key === "Escape") {
              event.stopPropagation();
              labelsDraft.revert();
            }
          }}
        />
      </Row>
      <Row label="Active" changed={t.changed.has("value")}>
        <MenuField
          size="sm"
          label="Active tab"
          className="screens-insp-menu screens-insp-wide"
          value={current}
          options={opts.map((opt) => ({ value: opt, label: opt }))}
          onChange={(value) => t.set({ value }, "Change active tab")}
        />
      </Row>
    </>
  );
}

export function ContentSection({ t, pictures }: { t: Target; pictures?: Pictures }) {
  const only = t.types.length === 1 ? t.types[0] : undefined;
  const colourRow = t.has("color") && !t.has("family") && (
    <Row label="Colour" changed={t.changed.has("color")}>
      <ColorField
        label="Colour"
        value={t.get("color")}
        tokens={t.doc.tokens}
        mode={t.mode}
        target={t.key}
        onCommit={(color) => t.set({ color }, "Change colour")}
      />
    </Row>
  );
  return (
    <Section title="Content">
      {t.has("text") && <Words t={t} name="text" label="Text" multiline />}
      {t.has("icon") && (
        <Row label="Icon" changed={t.changed.has("icon")}>
          <IconPicker value={t.get("icon")} onCommit={(icon) => t.set({ icon }, "Change icon")} />
        </Row>
      )}
      {t.has("src") && <PictureField t={t} pictures={pictures} />}
      {only === "image" && (
        <Row label="Scrim" changed={t.changed.has("scrim")}>
          <ColorField
            label="Image scrim"
            value={t.get("scrim")}
            tokens={t.doc.tokens}
            mode={t.mode}
            target={`${t.key}/scrim`}
            gradient
            none="None"
            onCommit={(scrim) => t.set({ scrim }, "Change scrim")}
          />
          {t.get("scrim") !== undefined && (
            <RemoveButton
              label="Remove scrim"
              onPress={() => t.set({ scrim: null }, "Remove scrim")}
            />
          )}
        </Row>
      )}
      {t.has("prompt") && (
        <Words t={t} name="prompt" label="Brief" placeholder="Describe the picture to generate" />
      )}
      {t.has("fit") && (
        <Row label="Fit" changed={t.changed.has("fit")}>
          <MenuField
            size="sm"
            label="Fit"
            className="screens-insp-menu screens-insp-wide"
            value={isMixed(t.get("fit")) ? "cover" : String(t.get("fit") ?? "cover")}
            options={[
              { value: "cover", label: "Fill the box" },
              { value: "contain", label: "Fit inside" },
              { value: "fill", label: "Stretch" },
            ]}
            onChange={(fit) => t.set({ fit: fit === "cover" ? null : fit }, "Change fit")}
          />
        </Row>
      )}
      {t.has("placeholder") && <Words t={t} name="placeholder" label="Placeholder" />}
      {t.has("value") && only === "field" && <Words t={t} name="value" label="Value" />}
      {t.has("value") && (only === "progress" || only === "slider") && (
        <NumberField
          label="Value"
          value={progressOf(t.get("value"))}
          target={t.key}
          placeholder={only === "slider" ? "50" : "0"}
          min={0}
          max={100}
          changed={t.changed.has("value")}
          onCommit={(value) =>
            value !== null && typeof value !== "number"
              ? undefined
              : t.set({ value: value === null ? null : String(value) }, "Change value")
          }
        />
      )}
      {only === "switch" && (
        <Row label="State" changed={t.changed.has("value")}>
          <Switch
            label="Switch on"
            checked={t.get("value") === "on" || t.get("value") === "true"}
            onChange={(on) => t.set({ value: on ? "on" : "off" }, "Toggle switch")}
          />
        </Row>
      )}
      {only === "segmented" && <SegmentedFields t={t} />}
      {(only === "switch" || only === "slider" || only === "segmented") && (
        <Words t={t} name="remember" label="Remember as" placeholder="Optional key" />
      )}
      {t.has("invalid") && (
        <Row label="Invalid" changed={t.changed.has("invalid")}>
          <Switch
            label="Invalid"
            checked={t.get("invalid") === true}
            onChange={(on) => t.set({ invalid: on ? true : null }, "Change invalid")}
          />
        </Row>
      )}
      {only === "chart" && <ChartFields t={t} />}
      {only === "icon" && (
        <NumberField
          label="Line weight"
          value={t.get("strokeW")}
          target={t.key}
          placeholder="2"
          min={0.5}
          max={4}
          step={0.25}
          changed={t.changed.has("strokeW")}
          onCommit={(strokeW) => t.set({ strokeW }, "Change line weight")}
        />
      )}
      {colourRow}
      <Words
        t={t}
        name="label"
        label="Read as"
        placeholder={only === "icon" || only === "image" ? "Not read" : "Its words"}
      />
    </Section>
  );
}
