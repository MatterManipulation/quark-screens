// @vitest-environment jsdom
// Components Sheet specimens scale down to their cell instead of scrolling.
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SpecimenFit } from "../ui/editor/components/SpecimenFit.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

function drawWithRoom(room: number, hugW = false) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(room);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <SpecimenFit width={hugW ? 0 : 280} hugW={hugW}>
        <span>Button</span>
      </SpecimenFit>,
    ),
  );
  const box = host.querySelector<HTMLElement>(".screens-specimen-art");
  const art = host.querySelector<HTMLElement>(".screens-specimen-art-inner");
  return { box, art };
}

test("a specimen wider than its cell scales down to fit, its height following", () => {
  const { box, art } = drawWithRoom(210);
  expect(box?.dataset.fit).toBe("scaled");
  expect(art?.style.width).toBe("280px");
  expect(art?.style.transform).toBe("scale(0.75)");
  expect(box?.style.height).toBe("45px");
});

test("a component drawn at its own width asks for all of it, so it grows back with its cell", () => {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
  const { box, art } = drawWithRoom(150, true);
  expect(art?.style.transform).toBe("scale(0.75)");
  expect(box?.style.width).toBe("200px");
});

test("a specimen with room keeps its size, untransformed", () => {
  const { box, art } = drawWithRoom(400);
  expect(box?.dataset.fit).toBeUndefined();
  expect(art?.style.transform).toBe("");
  expect(box?.style.height).toBe("");
});

test("the specimen box never scrolls", () => {
  const css = readFileSync("ui/editor/components/components-sheet.css", "utf8");
  const rule = /\.screens-specimen-art \{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toContain("overflow: hidden");
  expect(rule).not.toContain("overflow: auto");
});
