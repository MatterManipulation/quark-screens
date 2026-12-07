// The selection's name and kind, renamed in place; and, while a state is chosen,
// the plain line that edits land in that state only, with the way back to Default.
import { Button, RenameField, Tooltip } from "@matter/ui";
import { useState } from "react";
import { effectiveComponents } from "../../../src/model/library-view.js";
import { Glyph, layerGlyph, layerName } from "../glyph.js";
import { LayerActions } from "./LayerActions.js";
import { GlyphButton } from "./parts.js";
import type { Target } from "./target.js";

const kinds: Record<string, string> = {
  frame: "Frame",
  text: "Text",
  icon: "Icon",
  image: "Picture",
  field: "Field",
  progress: "Progress",
  dots: "Working dots",
  instance: "Instance",
};

export function StateLine({ name, onDefault }: { name: string; onDefault: () => void }) {
  return (
    <div className="screens-insp-state" role="status">
      <Glyph name="layers-2" size={12} />
      <span className="screens-insp-state-words">
        Changes apply to <strong>{name}</strong> only
      </span>
      <Button size="sm" variant="ghost" className="screens-insp-text-button" onClick={onDefault}>
        Edit Default
      </Button>
    </div>
  );
}

export function LayerHeader({ t, onDefault }: { t: Target; onDefault: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const only = t.nodes.length === 1 ? t.nodes[0] : undefined;
  const stateName = t.state ? t.screen.states?.find((s) => s.id === t.state)?.name : undefined;
  const drawn = t.instance?.component;
  const title = only ? layerName(only, effectiveComponents(t.doc)) : `${t.nodes.length} layers`;
  const isComponentRoot = Boolean(t.component && only && only.id === t.component.component.root.id);
  const kind = only
    ? t.isRoot
      ? `${kinds[only.type] ?? only.type} · screen`
      : isComponentRoot
        ? `${kinds[only.type] ?? only.type} · component root`
        : t.instance
          ? title === drawn?.name
            ? "Instance"
            : `Instance of ${drawn?.name ?? String(only.of)}`
          : t.inside
            ? `${kinds[only.type] ?? only.type} in ${t.inside.component.name}`
            : (kinds[only.type] ?? only.type)
    : [...new Set(t.types.map((type) => kinds[type] ?? type))].join(", ");
  const hidden = t.get("hidden");
  return (
    <header className="screens-insp-head">
      <div className="screens-insp-title-row">
        <span className="screens-insp-title-glyph" aria-hidden="true">
          <Glyph name={only ? layerGlyph(only) : "layers"} size={14} />
        </span>
        {renaming && only ? (
          <RenameField
            name={title}
            label="Layer name"
            className="screens-insp-rename"
            onDone={(name) => {
              setRenaming(false);
              if (name) t.set({ name }, "Rename layer");
            }}
          />
        ) : only ? (
          <Tooltip label="Rename layer">
            <button
              type="button"
              className="screens-insp-title"
              aria-label={`Rename ${title}`}
              onClick={() => setRenaming(true)}
            >
              {title}
            </button>
          </Tooltip>
        ) : (
          <h2 className="screens-insp-title" data-static="">
            {title}
          </h2>
        )}
        {!t.isRoot && !isComponentRoot && (
          <GlyphButton
            label={hidden === true ? "Show layer" : "Hide layer"}
            glyph={hidden === true ? "eye-off" : "eye"}
            pressed={hidden === true}
            onPress={() =>
              t.set(
                { hidden: hidden === true ? null : true },
                hidden === true ? "Show layer" : "Hide layer",
              )
            }
          />
        )}
        {!t.component && <LayerActions t={t} title={title} />}
      </div>
      <p className="screens-insp-kind">{kind}</p>
      {stateName && <StateLine name={stateName} onDefault={onDefault} />}
    </header>
  );
}
