// One side of a part, drawn: a swatch and hex, a screen or component in small, a picture,
// or its words. Pictures come from the document the side draws.
import type { DesignFile } from "../../../src/model/types.js";
import { Fitted } from "../../art/Fitted.js";
import { Swatch } from "../inspector/ColorField.js";
import type { Side } from "./values.js";

/** Where a document's pictures are: each side of a comparison draws from its own. */
export type AssetUrlOf = (doc: DesignFile) => (id: string) => string | undefined;

export function SideView({
  side,
  doc,
  mode,
  assetUrlOf,
}: {
  readonly side: Side;
  readonly doc: DesignFile;
  readonly mode: string;
  readonly assetUrlOf: AssetUrlOf;
}) {
  const assetUrl = assetUrlOf(doc);
  switch (side.kind) {
    case "color":
      return (
        <span className="screens-side screens-side-color">
          <Swatch shown={{ kind: "raw", value: side.paint }} modes={[]} />
          <span className="screens-side-words">{side.words}</span>
          {side.via && <span className="screens-side-via">{side.via}</span>}
        </span>
      );
    case "screen":
      return (
        <span className="screens-side screens-side-art">
          <Fitted
            file={doc}
            screen={side.screen}
            state={side.state}
            mode={mode}
            assetUrl={assetUrl}
          />
        </span>
      );
    case "picture": {
      const url = assetUrl(side.id);
      return (
        <span className="screens-side screens-side-art">
          {url && <img src={url} alt={doc.assets?.[side.id]?.name ?? ""} />}
        </span>
      );
    }
    case "words":
      return <span className="screens-side screens-side-words">{side.words}</span>;
    default:
      return <span className="screens-side screens-side-none">{side.words}</span>;
  }
}
