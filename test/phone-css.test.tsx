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
