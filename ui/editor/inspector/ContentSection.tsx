// What a layer holds: its words, icon, picture, a field's placeholder and value, a
// progress bar's value, and the name assistive technology reads for it.
import { MenuField, Switch, TextAreaField, TextField } from "@matter/ui";
import { useId } from "react";
import { typeNewline } from "../newline.js";
import { ColorField } from "./ColorField.js";
import { IconPicker } from "./IconPicker.js";
import { NumberField } from "./NumberField.js";
import { PictureField } from "./PictureField.js";
import { Row, Section } from "./parts.js";
import type { Pictures } from "./ReferenceSection.js";
import type { Target } from "./target.js";
import { typingPause, useDraft } from "./useDraft.js";
import { isMixed } from "./values.js";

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
  name: "text" | "placeholder" | "value" | "label" | "remember" | "shows";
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
      {t.has("value") && only === "progress" && (
        <NumberField
          label="Value"
          value={progressOf(t.get("value"))}
          target={t.key}
          placeholder="0"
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
      {t.has("invalid") && (
        <Row label="Invalid" changed={t.changed.has("invalid")}>
          <Switch
            label="Invalid"
            checked={t.get("invalid") === true}
            onChange={(on) => t.set({ invalid: on ? true : null }, "Change invalid")}
          />
        </Row>
      )}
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
