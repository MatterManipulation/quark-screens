// spec.json: the design as a platform-neutral spec for native teams. Each state's layer tree
// with components drawn as layers and tokens kept by name, the links, events and timers.
import { allScreens } from "../model/edit.js";
import { startOf } from "../model/routes.js";
import { runOf } from "../model/runs.js";
import type { DesignFile, Node, RunValue } from "../model/types.js";
import { insetsOf } from "../model/widths.js";
import { behaviours, type StepFacts } from "./flow.js";
import { exportTree, statesOf } from "./screen-css.js";

/** A tree for native teams: a text layer's runs each an object, plain ones with only words. */
function specTree(node: Node): Node {
  const runs = Array.isArray(node.runs) ? (node.runs as RunValue[]).map(runOf) : undefined;
  const children = node.children?.map(specTree);
  return runs || children
    ? { ...node, ...(runs && { runs }), ...(children && { children }) }
    : node;
}

export function specJson(
  file: DesignFile,
  facts: { readonly title: string; readonly version: number; readonly steps: readonly StepFacts[] },
): string {
  const { events, timers, endings } = behaviours(file, facts.steps);
  const spec = {
    format: "screens-spec/1",
    about:
      "Layers flow like CSS flexbox: a frame lays its children in a row or column (dir) with gap, pad, align and justify; w and h are px, fill or hug; scroll px or \"end\" shows a frame scrolled that far along its axis (a root always down). Values in braces are tokens by name (tokens/<mode>.tokens.json). A text layer's runs are stretches of its words in their own style (weight, family, size, fill: the words' colour, italic, chip: a ground with a 4 px radius and 1 px × 5 px padding); joined they are its text.",
    title: facts.title,
    version: facts.version,
    modes: file.tokens.modes,
    start: startOf(file) ?? null,
    ...(file.breakpoints && { breakpoints: file.breakpoints }),
    screens: allScreens(file).map((screen) => ({
      id: screen.id,
      name: screen.name,
      size: { w: screen.w, h: screen.h },
      insets: insetsOf(screen),
      ...(screen.mode && { mode: screen.mode }),
      states: statesOf(screen).map((state) => {
        const own = screen.states?.find((item) => item.id === state);
        return {
          id: state,
          name: own?.name ?? "Default",
          ...((own?.ends ?? (state === "default" && screen.ends)) && { ends: true }),
          ...(own?.keyboard && { keyboard: own.keyboard }),
          // The screen drawn beneath this one (a sheet over Home): draw it first.
          ...((own?.under ?? screen.under) && { under: own?.under ?? screen.under }),
          tree: specTree(exportTree(file, screen, state)),
        };
      }),
    })),
    links: file.links ?? [],
    events,
    timers,
    endings,
    journeys: file.journeys ?? [],
    ...(file.data && { data: file.data }),
  };
  return `${JSON.stringify(spec, null, 2)}\n`;
}
