// A line break typed into a words field: put in where the caret is, by the field itself,
// so it lands the same from any keyboard (some send Enter without the character).

/** Breaks the line at the caret (replacing a selection) and answers the field's words. */
export function typeNewline(field: HTMLTextAreaElement): string {
  field.setRangeText("\n", field.selectionStart, field.selectionEnd, "end");
  return field.value;
}
