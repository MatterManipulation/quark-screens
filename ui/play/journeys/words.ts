// A journey's steps as the person reads them: layers by their words, not their IDs.
import { shownTree } from "../../../src/model/data.js";
import { screenById } from "../../../src/model/edit.js";
import { fieldIn, type Namer, seconds, stepName } from "../../../src/model/journeys.js";
import { effectiveComponents } from "../../../src/model/library-view.js";
import type { Step } from "../../../src/model/routes.js";
import { findNode } from "../../../src/model/states.js";
import type { DesignFile, Journey, JourneyStep, Node } from "../../../src/model/types.js";
import { layerName } from "../../editor/glyph.js";

/** The first words inside a layer, for a pressable frame around a label. */
function firstWords(node: Node): string | undefined {
  if (node.type === "text" && typeof node.text === "string" && node.text.trim())
    return node.text.trim().slice(0, 48);
  for (const child of node.children ?? []) {
    const found = firstWords(child);
    if (found) return found;
  }
  return undefined;
}

function nameIn(file: DesignFile, here: Step, id: string, field = false): string {
  const screen = screenById(file, here.screen);
  const tree = screen && shownTree(file, screen, here.state);
  const node = tree && (field ? fieldIn(tree, id) : findNode(tree, id));
  if (!node) return id;
  if (node.type === "frame" && typeof node.name !== "string")
    return firstWords(node) ?? layerName(node, effectiveComponents(file));
  return layerName(node, effectiveComponents(file));
}

function words(file: DesignFile, step: JourneyStep, here: Step): string {
  if ("press" in step) return `Press “${nameIn(file, here, step.press)}”`;
  if ("type" in step) return `Type “${step.type}” in ${nameIn(file, here, step.into, true)}`;
  if ("event" in step) return step.event;
  if ("wait" in step) return `Wait ${seconds(step.wait)}`;
  if ("back" in step) return "Go back";
  const want = step.expect;
  const at = stepName(file, want);
  if (want.text !== undefined) return `See “${want.text}” on ${at}`;
  if (want.layer) return `See ${nameIn(file, want, want.layer)} on ${at}`;
  return want.finished ? `Finished on ${at}` : `See ${at}`;
}

/** Each step in words, reading layers on the step the journey stands on then. */
export function journeyWords(file: DesignFile, journey: Journey): string[] {
  let here: Step = journey.from;
  return journey.steps.map((step) => {
    const said = words(file, step, here);
    if ("expect" in step)
      here = {
        screen: step.expect.screen,
        ...(step.expect.state && step.expect.state !== "default" && { state: step.expect.state }),
      };
    return said;
  });
}

/** Failures name a layer by its words, quoted, as the person sees it. */
export const personNamer =
  (file: DesignFile): Namer =>
  (step, id) =>
    `“${nameIn(file, step, id)}”`;
