// The two layer kinds Art draws with markup of their own: an icon from the bundled catalog
// and the working dots. Drawn exactly as before; only their home moved out of Art.tsx.
import { type CSSProperties, useId } from "react";
import { iconMarkup } from "../../src/model/icons.js";
import type { Css } from "../../src/model/style.js";
import type { Resolver } from "../../src/model/tokens.js";
import type { Node } from "../../src/model/types.js";
import { renderVectorSvg, vectorAspectRatio } from "../../src/model/vector-safe.js";
import type { Press } from "./Art.js";

const css = (value: Css) => value as CSSProperties;

export function Icon({
  node,
  layer,
  motion,
  style,
  press,
}: {
  node: Node;
  layer: string | undefined;
  motion?: string;
  style: Css;
  press?: Press;
}) {
  // A glyph with a mask inside needs IDs of its own in each drawing.
  const key = useId();
  const markup =
    iconMarkup(String(node.icon ?? ""), key) ??
    '<rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="3 3"/>';
  return (
    <svg
      data-layer={layer}
      data-motion={motion}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={typeof node.strokeW === "number" ? node.strokeW : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={node.label ? "img" : undefined}
      aria-label={typeof node.label === "string" ? node.label : undefined}
      aria-hidden={node.label || press?.role ? undefined : true}
      style={css(style)}
      {...press}
      // The catalog's own markup: Lucide and Matter glyphs bundled with Screens.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: trusted bundled icon markup
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

export function Vector({
  node,
  layer,
  motion,
  style,
  resolve,
  press,
}: {
  node: Node;
  layer: string | undefined;
  motion?: string;
  style: Css;
  resolve: Resolver;
  press?: Press;
}) {
  const key = useId();
  const viewBox = typeof node.viewBox === "string" ? node.viewBox : "0 0 24 24";
  const markup = typeof node.svg === "string" ? renderVectorSvg(node.svg, resolve, key) : "";
  return (
    <svg
      data-layer={layer}
      data-motion={motion}
      viewBox={viewBox}
      preserveAspectRatio={vectorAspectRatio(node.fit)}
      role={node.label ? "img" : undefined}
      aria-label={typeof node.label === "string" ? node.label : undefined}
      aria-hidden={node.label || press?.role ? undefined : true}
      style={css(style)}
      {...press}
      // Validated against strict shape/attribute allowlist and fail-closed inside renderVectorSvg.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: validated allowlisted vector shapes
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

export function Dots({
  node,
  layer,
  motion,
  style,
  still,
  press,
}: {
  node: Node;
  layer: string | undefined;
  motion?: string;
  style: Css;
  still: boolean;
  press: Press;
}) {
  const size = typeof node.size === "number" ? node.size : 4;
  const dot: CSSProperties = {
    width: size,
    height: size,
    borderRadius: size,
    background: "currentColor",
    display: "block",
  };
  return (
    <span
      data-layer={layer}
      data-motion={motion}
      className={still ? "screens-dots" : "screens-dots playing"}
      style={css(style)}
      role="presentation"
      {...press}
    >
      <span style={dot} />
      <span style={dot} />
      <span style={dot} />
    </span>
  );
}
