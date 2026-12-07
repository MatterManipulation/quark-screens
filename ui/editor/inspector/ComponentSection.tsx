// A picked instance: which component it draws, and its properties as plain controls.
// A value set back to the property's default is dropped, so the instance follows the component.
import { MenuField, Switch, TextField } from "@matter/ui";
import { useId } from "react";
import { propValue } from "../../../src/model/components.js";
import { effectiveComponents } from "../../../src/model/library-view.js";
import type { Node, Prop, PropValue } from "../../../src/model/types.js";
import { IconPicker } from "./IconPicker.js";
import { Row, Section } from "./parts.js";
import type { Target } from "./target.js";
import { useDraft } from "./useDraft.js";

const shown = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

function PropText({
  t,
  name,
  value,
  onCommit,
}: {
  t: Target;
  name: string;
  value: string;
  onCommit: (text: string) => void;
}) {
  const id = useId();
  const draft = useDraft(value, `${t.key}/${name}`, onCommit);
  return (
    <Row label={shown(name)} htmlFor={id}>
      <TextField
        id={id}
        size="sm"
        className="screens-insp-text"
        maxLength={4000}
        value={draft.text}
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

function PropControl({ t, node, name, prop }: { t: Target; node: Node; name: string; prop: Prop }) {
  const value = propValue(node, name, prop);
  const set = (next: PropValue) =>
    t.set(
      { props: { [name]: next === ("default" in prop ? prop.default : undefined) ? null : next } },
      `Change ${name}`,
    );
  switch (prop.kind) {
    case "text":
      return <PropText t={t} name={name} value={String(value ?? "")} onCommit={set} />;
    case "icon":
      return (
        <Row label={shown(name)}>
          <IconPicker value={value} onCommit={set} />
        </Row>
      );
    case "toggle":
      return (
        <Row label={shown(name)}>
          <Switch label={shown(name)} checked={value === true} onChange={set} />
        </Row>
      );
    case "variant":
      return (
        <Row label={shown(name)}>
          <MenuField
            size="sm"
            label={shown(name)}
            className="screens-insp-menu screens-insp-wide"
            value={String(value)}
            options={prop.options.map((option) => ({ value: option, label: shown(option) }))}
            onChange={set}
          />
        </Row>
      );
    default:
      return null;
  }
}

export function ComponentSection({ t }: { t: Target }) {
  if (!t.instance) return null;
  const { node, component } = t.instance;
  const components = Object.entries(effectiveComponents(t.doc) ?? {});
  const props = Object.entries(component?.props ?? {});
  return (
    <Section title="Properties">
      <Row label="Component">
        <MenuField
          size="sm"
          label="Component"
          className="screens-insp-menu screens-insp-wide"
          value={String(node.of ?? "")}
          options={components.map(([id, item]) => ({ value: id, label: item.name }))}
          onChange={(of) => t.set({ of, props: null, over: null }, "Change component")}
        />
      </Row>
      {props.map(([name, prop]) => (
        <PropControl key={name} t={t} node={node} name={name} prop={prop} />
      ))}
    </Section>
  );
}
