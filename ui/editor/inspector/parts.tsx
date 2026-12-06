// The inspector's frame: sections under one hairline each, rows of a label and its control,
// and the small glyph choices design tools use for direction, alignment and text style.
import { ActionMenu, Button, Tooltip, useActionMenu } from "@matter/ui";
import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { Glyph } from "../glyph.js";

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="screens-insp-section" aria-labelledby={id}>
      <div className="screens-insp-section-head">
        <h3 id={id} className="screens-insp-section-title">
          {title}
        </h3>
        {action && <div className="screens-insp-section-actions">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** A label and its control on one line. `changed` marks a value a state sets. */
export function Row({
  label,
  htmlFor,
  changed,
  children,
}: {
  label: string;
  htmlFor?: string;
  changed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="screens-insp-row" data-changed={changed || undefined}>
      {htmlFor ? (
        <label className="screens-insp-label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="screens-insp-label">{label}</span>
      )}
      <div className="screens-insp-control">{children}</div>
    </div>
  );
}

/** A quiet glyph button with its name in a tooltip. */
export function GlyphButton({
  label,
  glyph,
  pressed,
  disabled,
  busy,
  onPress,
}: {
  label: string;
  glyph: string;
  pressed?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Tooltip label={label}>
      <Button
        size="sm"
        variant={pressed === undefined ? undefined : "ghost"}
        active={pressed}
        aria-pressed={pressed}
        aria-label={label}
        disabled={disabled}
        busy={busy}
        className="screens-insp-glyph"
        icon={<Glyph name={glyph} />}
        onClick={onPress}
      />
    </Tooltip>
  );
}

export type GlyphOption<V extends string> = {
  readonly value: V;
  readonly label: string;
  readonly glyph: string;
};

/** One of two to four, drawn as glyphs side by side; arrows move the choice. */
export function GlyphChoice<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V | undefined;
  options: readonly GlyphOption<V>[];
  onChange: (value: V) => void;
}) {
  const at = options.findIndex((option) => option.value === value);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = options[(Math.max(at, 0) + step + options.length) % options.length];
    if (!next) return;
    onChange(next.value);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
    buttons[options.indexOf(next)]?.focus();
  };
  return (
    <div className="screens-insp-choice" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((option, index) => {
        const chosen = option.value === value;
        return (
          <Tooltip key={option.value} label={option.label}>
            <Button
              size="sm"
              variant="ghost"
              role="radio"
              aria-checked={chosen}
              aria-label={option.label}
              tabIndex={chosen || (at < 0 && index === 0) ? 0 : -1}
              active={chosen}
              className="screens-insp-choice-option"
              icon={<Glyph name={option.glyph} />}
              onClick={() => onChange(option.value)}
            />
          </Tooltip>
        );
      })}
    </div>
  );
}

export type AddEntry = { readonly label: string; readonly onSelect: () => void };

/** Once what was added is drawn, its section scrolls into view in the panel. */
function reveal(from: HTMLElement | null) {
  const section = from?.closest("section");
  if (!section) return;
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      section.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" }),
    ),
  );
}

/** A section's "+": adds what it lists, or the one thing when there is one. */
export function AddButton({ label, entries }: { label: string; entries: readonly AddEntry[] }) {
  const menu = useActionMenu({ disabled: entries.length < 2 });
  const here = useRef<HTMLSpanElement>(null);
  if (entries.length === 0) return null;
  const added = (entry: AddEntry) => () => {
    entry.onSelect();
    reveal(here.current);
  };
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only)
    return (
      <span ref={here} className="screens-insp-add">
        <GlyphButton label={only.label} glyph="plus" onPress={added(only)} />
      </span>
    );
  return (
    <span ref={here} className="screens-insp-add">
      <Tooltip label={label}>
        <Button
          size="sm"
          aria-label={label}
          className="screens-insp-glyph"
          icon={<Glyph name="plus" />}
          {...menu.button}
        />
      </Tooltip>
      <ActionMenu
        menu={menu}
        label={label}
        groups={[entries.map((entry) => ({ label: entry.label, onSelect: added(entry) }))]}
      />
    </span>
  );
}

/** The "−" at a row's end that takes a field away. */
export function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <GlyphButton label={label} glyph="minus" onPress={onPress} />;
}
