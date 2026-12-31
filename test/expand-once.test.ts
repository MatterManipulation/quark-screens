import { expect, test } from "vitest";
import { componentLimits, expandChecked } from "../src/model/components.js";
import type { Components, Node } from "../src/model/types.js";

const frame = (id: string, children: readonly Node[] = []) =>
  ({ id, type: "frame", children }) as unknown as Node;
const use = (id: string, of: string) => ({ id, type: "instance", of }) as unknown as Node;

test("an instance already drawn once is still refused where a limit is reached", () => {
  // Arrange: one leaf instance, drawn first on its own.
  const leaf = use("leaf", "small");
  const nested = (n: number): Components[string] => ({
    name: `N${n}`,
    root: frame("r", [n === componentLimits.nesting ? leaf : use("x", `n${n + 1}`)]),
  });
  const components: Components = {
    small: { name: "Small", root: frame("r", [frame("a")]) },
    ...Object.fromEntries(
      Array.from({ length: componentLimits.nesting }, (_, i) => [`n${i + 1}`, nested(i + 1)]),
    ),
  };
  expect(expandChecked(leaf, components).problems).toEqual([]);

  // Act: the same object at the bottom of a full nest, and after a screen's last layer.
  const deep = expandChecked(use("top", "n1"), components);
  const filler = Array.from({ length: componentLimits.drawn - 1 }, (_, i) => frame(`f${i}`));
  const full = expandChecked(frame("screen", [...filler, leaf]), components);
  const fits = expandChecked(frame("screen", [...filler.slice(1), leaf]), components);

  // Assert
  expect(deep.problems).toEqual([
    `of: components nest deeper than ${componentLimits.nesting} levels.`,
  ]);
  expect(full.problems).toEqual([`Instances draw more than ${componentLimits.drawn} layers here.`]);
  expect(fits.problems).toEqual([]);
});
