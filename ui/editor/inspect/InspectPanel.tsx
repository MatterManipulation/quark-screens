// Inspect's panel: reads, never edits. For the picked layer, each value as written, the
// token chain it resolves through to what this mode draws, and where it comes from (a
// state, a width, the component, an override); then its CSS and its tokens to copy. The
// screen's Ready mark is the one thing it changes.
import "./inspect.css";
import { CopyButton, Switch } from "@matter/ui";
import type { Op } from "../../../src/model/edit.js";
import { type FieldSpec, fields } from "../../../src/model/fields.js";
import { effectiveComponents, withLibraries } from "../../../src/model/library-view.js";
import {
  className,
  cssText,
  layerSpec,
  type SpecValue,
  tokensCss,
  valueWords,
} from "../../../src/model/spec.js";
import { findNode, stateTree } from "../../../src/model/states.js";
import type { DesignFile, Screen } from "../../../src/model/types.js";
import { widthLabel } from "../../../src/model/widths.js";
import { Glyph, layerGlyph, layerName } from "../glyph.js";
import { Swatch } from "../inspector/ColorField.js";
import { Section } from "../inspector/parts.js";
import { colorWords } from "../inspector/values.js";

type Props = {
  readonly doc: DesignFile;
  readonly screen: Screen;
  readonly state: string | undefined;
  readonly mode: string;
  /** The width the screen is drawn at, when not its own. */
  readonly width: number | undefined;
  readonly layer: string | undefined;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
};

const registry = fields as Readonly<Record<string, FieldSpec>>;
const paints = new Set(["color", "paint"]);

const written = valueWords;

/** What a value draws, as a builder reads it. */
function Drawn({ value, kind }: { readonly value: unknown; readonly kind?: string }) {
  if (typeof value === "string" && kind && paints.has(kind) && !value.includes("gradient"))
    return (
      <span className="screens-spec-drawn">
        <Swatch shown={{ kind: "raw", value }} modes={[]} />
        <span className="screens-spec-mono">{colorWords(value)}</span>
      </span>
    );
  return <span className="screens-spec-drawn screens-spec-mono">{written(value)}</span>;
}

function ValueRow({ value }: { readonly value: SpecValue }) {
  const spec = registry[value.field];
  const steps = value.chain && value.chain.length > 1 ? value.chain.slice(1) : [];
  const shows = value.resolved !== undefined ? value.resolved : value.value;
  const token = value.chain !== undefined;
  return (
    <li className="screens-spec-row">
      <span className="screens-spec-label">{spec?.label ?? value.field}</span>
      <span className="screens-spec-value">
        <span className="screens-spec-chain">
          {token ? (
            <span className="screens-spec-token">{written(value.value)}</span>
          ) : (
            value.resolved !== undefined && (
              <span className="screens-spec-mono screens-spec-faint">{written(value.value)}</span>
            )
          )}
          {steps.map((step) => (
            <span key={step} className="screens-spec-step">
              <Glyph name="arrow-right" size={10} />
              <span className="screens-spec-token">{step}</span>
            </span>
          ))}
          {(token || value.resolved !== undefined) && <Glyph name="arrow-right" size={10} />}
          <Drawn value={shows} kind={spec?.kind} />
        </span>
        {value.from !== "layer" && <span className="screens-spec-from">{value.from}</span>}
      </span>
    </li>
  );
}

export function InspectPanel({ doc, screen, state, mode, width, layer, onApply }: Props) {
  const view = withLibraries(doc);
  const shownMode = screen.mode ?? mode;
  const spec = layer
    ? layerSpec(view, screen, { layer, mode: shownMode, state, width })
    : undefined;
  const node = layer ? findNode(stateTree(screen, state), layer) : undefined;
  const stateName = state ? screen.states?.find((item) => item.id === state)?.name : undefined;
  const where = [
    stateName ?? "Default",
    shownMode[0]?.toUpperCase() + shownMode.slice(1),
    width !== undefined && width !== screen.w ? widthLabel(doc, width) : undefined,
  ].filter(Boolean);
  const title = spec
    ? node
      ? layerName(node, effectiveComponents(doc))
      : spec.layer
    : screen.name;
  const css = spec ? cssText(spec.css, className(spec.layer)) : "";
  const tokens = spec && spec.tokens.length > 0 ? tokensCss(view, spec.tokens, shownMode) : "";
  return (
    <section className="screens-inspector screens-spec" aria-label="Inspect">
      <div className="screens-insp-head">
        <div className="screens-insp-title-row">
          <span className="screens-insp-title-glyph">
            <Glyph name={node ? layerGlyph(node) : "smartphone"} />
          </span>
          <span className="screens-insp-title" data-static>
            {title}
          </span>
        </div>
        <span className="screens-insp-kind">{where.join(" · ")}</span>
      </div>
      <div className="screens-spec-ready">
        <span className="screens-spec-ready-words">
          Ready to build
          <span className="screens-spec-faint">{screen.name}</span>
        </span>
        <Switch
          label="Ready to build"
          checked={screen.ready === true}
          onChange={(ready) =>
            onApply(
              [{ op: "screen", id: screen.id, ready }],
              ready ? "Mark ready" : "Mark not ready",
            )
          }
        />
      </div>
      {!spec ? (
        <p className="screens-spec-hint">Pick a layer to read its values.</p>
      ) : (
        <>
          {spec.component && (
            <Section title={`Instance of ${spec.component.name}`}>
              {spec.props && (
                <ul className="screens-spec-list">
                  {Object.entries(spec.props).map(([name, value]) => (
                    <li key={name} className="screens-spec-row">
                      <span className="screens-spec-label">{name}</span>
                      <span className="screens-spec-value screens-spec-mono">{String(value)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          <Section title="Values">
            <ul className="screens-spec-list">
              {spec.values.map((value) => (
                <ValueRow key={value.field} value={value} />
              ))}
            </ul>
            {spec.states.length > 0 && (
              <p className="screens-spec-note">Changes in {spec.states.join(", ")}</p>
            )}
          </Section>
          <Section title="CSS" action={<CopyButton text={css} label="Copy CSS" />}>
            <pre className="screens-spec-code">{css}</pre>
          </Section>
          {tokens && (
            <Section title="Tokens" action={<CopyButton text={tokens} label="Copy tokens" />}>
              <pre className="screens-spec-code">{tokens}</pre>
            </Section>
          )}
        </>
      )}
    </section>
  );
}
