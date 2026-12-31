// @vitest-environment jsdom
// The phone's stylesheet is the phone's: a card in chat or in a pane, on a computer, has none of it.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("no phone rule reaches a design's card in a conversation", () => {
  const sheet = document.createElement("style");
  sheet.textContent = readFileSync("ui/phone/phone.css", "utf8");
  document.head.append(sheet);
  const card = document.createElement("div");
  card.className = "screens-card";
  card.dataset.place = "preview";
  document.body.append(card);
  const reaching = [...(sheet.sheet?.cssRules ?? [])]
    .filter((rule): rule is CSSStyleRule => "selectorText" in rule)
    .filter((rule) => card.matches(rule.selectorText))
    .map((rule) => rule.cssText);
  expect(reaching).toEqual([]);
});

test.each([
  ["a screen alone", "screens-full", false],
  ["Try it", "screens-player", true],
] as const)("in the hand what the editor has to say shows over %s", (_, filling, playing) => {
  document.head.replaceChildren();
  for (const each of ["editor/editor", "play/play", "phone/phone"]) {
    const sheet = document.createElement("style");
    sheet.textContent = readFileSync(`ui/${each}.css`, "utf8");
    document.head.append(sheet);
  }
  document.body.innerHTML = `<div class="screens-editor" data-hand="true">
    <div class="screens-stage" data-compact="true" ${playing ? 'data-playing="true"' : ""}>
      <section class="${filling}" data-variant="window" data-full="true"></section>
      <div class="screens-notice"></div><div class="screens-clash"></div>
    </div></div>`;
  const styleOf = (name: string) =>
    getComputedStyle(document.querySelector(`.${name}`) as HTMLElement);
  for (const said of ["screens-notice", "screens-clash"]) {
    expect(styleOf(said).visibility).toBe("visible");
    expect(Number(styleOf(said).zIndex)).toBeGreaterThan(Number(styleOf(filling).zIndex));
  }
});
