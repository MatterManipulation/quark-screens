// Styled words: a text layer's runs, each its words drawn in its own weight, font and chip,
// with what sets it apart. Opening one sets its weight, font, colour and chip.
import "./runs.css";
import { MenuField } from "@matter/ui";
import { type CSSProperties, useState } from "react";
import { runCss } from "../../../src/model/run-style.js";
import { runsOf } from "../../../src/model/runs.js";
import { makeResolver } from "../../../src/model/tokens.js";
import type { Run, RunValue } from "../../../src/model/types.js";
import { fontFamilies } from "../../art/fonts.js";
import { ColorField } from "./ColorField.js";
import { GlyphButton, RemoveButton, Row, Section } from "./parts.js";
import { changeRun, describeRun } from "./runs.js";
import type { Target } from "./target.js";
import { tokenLabel, tokensOfType, weightName, weights } from "./values.js";

/** A run's words for its row: on one line, without the spaces at its ends that join it to
 * its neighbours (they would only indent the row). */
const quoted = (text: string) => text.replace(/\s+/g, " ").trim();

export function RunSection({ t }: { t: Target }) {
  const node = t.nodes.length === 1 ? t.nodes[0] : undefined;
  const runs = node && runsOf(node);
  const [open, setOpen] = useState<number>();
  if (!node || !runs) return null;
  const stored = node.runs as readonly RunValue[];
  const resolve = makeResolver(t.doc.tokens, t.mode);
  const change = (index: number, patch: Parameters<typeof changeRun>[2], label: string) =>
    t.set({ runs: changeRun(stored, index, patch) }, label);
  return (
    <Section
      title="Styled words"
      action={
        <GlyphButton
          label="Make the words plain"
          glyph="remove-formatting"
          onPress={() => t.set({ runs: null }, "Make the words plain")}
        />
      }
    >
      <ul className="screens-insp-runs">
        {runs.map((run, index) => {
          const shown = open === index;
          // The words in the run's own weight and font, in the panel's colour and size; a chip
          // is drawn as the panel's own, so the words read on it in any mode.
          const { fontWeight, fontFamily, fontStyle } = runCss(run, resolve);
          const look = { fontWeight, fontFamily, fontStyle };
          return (
            // Runs are positions in the words: the index is their identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: runs have no IDs of their own
            <li key={index} className="screens-insp-run" data-open={shown || undefined}>
              <button
                type="button"
                className="screens-insp-run-pick"
                aria-expanded={shown}
                onClick={() => setOpen(shown ? undefined : index)}
              >
                <span className="screens-insp-run-words">
                  <span
                    className={run.chip === undefined ? undefined : "screens-insp-run-chip"}
                    style={look as CSSProperties}
                  >
                    {quoted(run.text) || <span className="screens-insp-run-space">Space</span>}
                  </span>
                </span>
                <span className="screens-insp-run-style">{describeRun(run)}</span>
              </button>
              {shown && (
                <RunControls
                  t={t}
                  run={run}
                  onChange={(patch, label) => change(index, patch, label)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function RunControls({
  t,
  run,
  onChange,
}: {
  t: Target;
  run: Run;
  onChange: (patch: Parameters<typeof changeRun>[2], label: string) => void;
}) {
  const weightTokens = tokensOfType(t.doc.tokens, "fontWeight");
  const familyTokens = tokensOfType(t.doc.tokens, "fontFamily");
  const key = `${t.key}/${run.text}`;
  return (
    <div className="screens-insp-run-controls">
      <Row label="Weight">
        <MenuField
          size="sm"
          label="Weight of these words"
          className="screens-insp-menu screens-insp-wide"
          value={run.weight === undefined ? "" : String(run.weight)}
          options={[
            { value: "", label: "As the layer" },
            ...weights.map((value) => ({ value: String(value), label: weightName(value) })),
            ...weightTokens.map((name) => ({
              value: `{${name}}`,
              label: tokenLabel(name),
              group: "Tokens",
            })),
          ]}
          onChange={(next) =>
            onChange(
              { weight: next === "" ? null : next.startsWith("{") ? next : Number(next) },
              "Change the words' weight",
            )
          }
        />
      </Row>
      <Row label="Font">
        <MenuField
          size="sm"
          label="Font of these words"
          className="screens-insp-menu screens-insp-wide"
          value={typeof run.family === "string" ? run.family : ""}
          options={[
            { value: "", label: "As the layer" },
            ...familyTokens.map((name) => ({
              value: `{${name}}`,
              label: tokenLabel(name),
              group: "Tokens",
            })),
            ...fontFamilies.map((name) => ({
              value: name,
              label: name,
              face: `"${name}"`,
              group: "Fonts",
            })),
          ]}
          onChange={(next) => onChange({ family: next || null }, "Change the words' font")}
        />
      </Row>
      <Row label="Colour">
        <div className="screens-insp-run-colour">
          <ColorField
            label="Colour of these words"
            value={run.fill}
            tokens={t.doc.tokens}
            mode={t.mode}
            target={`${key}/fill`}
            none="As the layer"
            onCommit={(fill) => onChange({ fill }, "Change the words' colour")}
          />
          {run.fill !== undefined && (
            <RemoveButton
              label="Use the layer's colour"
              onPress={() => onChange({ fill: null }, "Change the words' colour")}
            />
          )}
        </div>
      </Row>
      <Row label="Chip">
        <div className="screens-insp-run-colour">
          <ColorField
            label="Chip behind these words"
            value={run.chip}
            tokens={t.doc.tokens}
            mode={t.mode}
            target={`${key}/chip`}
            none="No chip"
            onCommit={(chip) => onChange({ chip }, "Change the words' chip")}
          />
          {run.chip !== undefined && (
            <RemoveButton
              label="Take the chip away"
              onPress={() => onChange({ chip: null }, "Change the words' chip")}
            />
          )}
        </div>
      </Row>
    </div>
  );
}
