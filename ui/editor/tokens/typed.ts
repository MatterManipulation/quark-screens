// A new token's value as typed beside its name: a colour, a size, a font, a weight or a
// shadow. A colour typed once is that colour in every mode (dark starts as light).
import type { Token, Tokens, TokenType } from "../../../src/model/types.js";
import { tokenValueProblem } from "../../../src/model/validate.js";
import { normalizeColor } from "../inspector/values.js";

/** What the value field shows before anything is typed, by kind. */
export const valueHints: Partial<Record<TokenType, string>> = {
  color: "Hex or rgba",
  dimension: "16",
  number: "1",
  fontFamily: "Inter",
  fontWeight: "400",
  shadow: "0 2 8 0 rgba(0,0,0,0.2)",
};

export function typedToken(
  tokens: Tokens,
  type: TokenType,
  text: string,
): { readonly ok: true; readonly token: Token } | { readonly ok: false; readonly problem: string } {
  const raw = text.trim();
  let value: string | number | undefined;
  if (type === "color") value = normalizeColor(raw);
  else if (type === "dimension" || type === "number" || type === "fontWeight") {
    const number = Number(raw.replace(/px$/i, ""));
    value = raw !== "" && Number.isFinite(number) ? number : undefined;
  } else value = raw || undefined;
  if (value === undefined)
    return {
      ok: false,
      problem:
        type === "color"
          ? "Value: give a hex or rgba colour."
          : `Value: give one like ${valueHints[type] ?? "16"}.`,
    };
  const problem = tokenValueProblem(type, value);
  if (problem) return { ok: false, problem: `Value: ${problem}` };
  if (type === "color" && tokens.modes.length > 1)
    return {
      ok: true,
      token: { type, modes: Object.fromEntries(tokens.modes.map((mode) => [mode, value])) },
    };
  return { ok: true, token: { type, value } };
}
