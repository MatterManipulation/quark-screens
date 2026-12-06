// The Code packet half of Export: what the packet printed from the picked Version holds.
import type { DesignFile } from "../../../src/model/types.js";
import { insideRows } from "./inside.js";

export function PacketPane({ doc }: { doc: DesignFile }) {
  return (
    <div className="screens-export-packet">
      <ul className="screens-export-inside" aria-label="Inside the packet">
        {insideRows(doc).map((row) => (
          <li key={row.name}>
            <span className="screens-export-name">{row.name}</span>
            <span className="screens-export-holds">{row.holds}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
