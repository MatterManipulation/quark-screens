// Sample data: one row per data set the screen repeats over, picking which sample the board,
// Try it and pictures show. In a state, a pick is that state's own (marked as changed);
// picking the screen's own sample again clears it.
import { MenuField } from "@matter/ui";
import type { DesignFile, Screen } from "../../../src/model/types.js";
import { Row, Section } from "./parts.js";
import { pickOps, sampleRows } from "./samples.js";
import type { Apply } from "./target.js";

export function SampleSection({
  doc,
  screen,
  state,
  apply,
}: {
  doc: DesignFile;
  screen: Screen;
  state: string | undefined;
  apply: Apply;
}) {
  const rows = sampleRows(doc, screen, state);
  if (!rows.length) return null;
  return (
    <Section title="Sample data">
      {rows.map((row) => (
        <Row key={row.set} label={row.label} changed={row.own}>
          <MenuField
            size="sm"
            label={`Sample of ${row.set}`}
            className="screens-insp-menu screens-insp-wide"
            value={row.value}
            options={row.options}
            onChange={(sample) =>
              apply(pickOps(doc, screen, state, row.set, sample), "Change sample data")
            }
          />
        </Row>
      ))}
    </Section>
  );
}
