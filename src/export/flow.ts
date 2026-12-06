// The flow as data for the packet: the links that apply at every step (as Try it reads them),
// the words the flow panel and the journey tests use for a way on that isn't a press, and the
// facts the README tells an implementer (events, timers, endings).
import { allScreens } from "../model/edit.js";
import { playNow } from "../model/play.js";
import { endsAt, linksAt, type Step, startOf, stepKey } from "../model/routes.js";
import type { DesignFile, Link, Screen } from "../model/types.js";
import { literal } from "./names.js";

export type StepFacts = {
  readonly key: string;
  readonly screen: Screen;
  readonly state: string;
  readonly name: string;
  readonly links: readonly (Link & { readonly words?: string })[];
  readonly ends: boolean;
};

const stateName = (screen: Screen, state: string) =>
  state === "default"
    ? "Default"
    : (screen.states?.find((item) => item.id === state)?.name ?? state);

/** Every step of the file with its links; a way on that isn't a press carries its words. */
export function flowSteps(file: DesignFile): StepFacts[] {
  return allScreens(file).flatMap((screen) =>
    ["default", ...(screen.states ?? []).map((item) => item.id)].map((state) => {
      const step: Step = state === "default" ? { screen: screen.id } : { screen: screen.id, state };
      // As if a step came before, so a link back is offered too.
      const now = playNow(file, {
        start: step,
        step,
        history: [step],
        values: {},
        finished: false,
        visit: 0,
      });
      const words = new Map(now.prompts.map((prompt) => [prompt.link, prompt.words]));
      return {
        key: stepKey(step),
        screen,
        state,
        name: `${screen.name} · ${stateName(screen, state)}`,
        links: linksAt(file, step).map((link) => {
          const said = words.get(link);
          return said === undefined ? link : { ...link, words: said };
        }),
        ends: endsAt(file, step),
      };
    }),
  );
}

export function stepName(file: DesignFile, to: Link["to"]): string {
  if (to === null) return "the end";
  if (to === "back") return "the step before";
  const screen = allScreens(file).find((item) => item.id === to.screen);
  return screen ? `${screen.name} · ${stateName(screen, to.state ?? "default")}` : to.screen;
}

/** src/flow.ts: the screens by ID, the modes, and the links at every step. */
export function flowTs(
  file: DesignFile,
  steps: readonly StepFacts[],
  components: ReadonlyMap<string, string>,
): string {
  const start = startOf(file);
  const screens = allScreens(file);
  const imports = screens.map((screen) => {
    const name = components.get(screen.id) ?? "";
    return `import { ${name} } from "./screens/${name}";`;
  });
  const entries = screens.map((screen) => {
    const states = Object.fromEntries(
      ["default", ...(screen.states ?? []).map((item) => item.id)].map((id) => [
        id,
        stateName(screen, id),
      ]),
    );
    return `  ${literal(screen.id)}: { name: ${literal(screen.name)}, component: ${components.get(screen.id)}, states: ${JSON.stringify(states)} },`;
  });
  const stepsJson = Object.fromEntries(
    steps.map((step) => [
      step.key,
      step.links.map(({ from, on, after, event, label, to, words }) => ({
        from,
        ...(on && { on }),
        ...(after !== undefined && { after }),
        ...(event && { event }),
        ...(label && { label }),
        ...(words && { words }),
        to,
      })),
    ]),
  );
  return [
    "// The flow: printed by Screens. Printing the packet again replaces this file.",
    'import type { ComponentType } from "react";',
    'import type { Flow } from "./runtime";',
    'import type { ScreenProps } from "./ui";',
    ...imports,
    "",
    `export const modes: readonly string[] = ${JSON.stringify(file.tokens.modes)};`,
    "",
    "type Entry = {",
    "  readonly name: string;",
    "  // Each screen takes its own state names; the flow passes the step's.",
    "  // biome-ignore lint/suspicious/noExplicitAny: a registry of differently typed screens",
    "  readonly component: ComponentType<ScreenProps<any>>;",
    "  readonly states: Readonly<Record<string, string>>;",
    "};",
    "",
    "export const screens: Readonly<Record<string, Entry>> = {",
    ...entries,
    "};",
    "",
    "export const flow: Flow = {",
    `  start: ${JSON.stringify({ screen: start?.screen ?? screens[0]?.id ?? "", state: start?.state ?? "default" })},`,
    `  ends: ${JSON.stringify(steps.filter((step) => step.ends).map((step) => step.key))},`,
    `  steps: ${JSON.stringify(stepsJson, null, 2).replace(/\n/g, "\n  ")},`,
    "};",
    "",
  ].join("\n");
}

export type Behaviour = { readonly what: string; readonly where: readonly string[] };

/** Outside events and timers the implementer's app must supply, with the steps that wait for each. */
export function behaviours(file: DesignFile, steps: readonly StepFacts[]) {
  const events = new Map<string, string[]>();
  const timers: string[] = [];
  for (const step of steps)
    for (const link of step.links) {
      if (link.on === "event" && link.event) {
        const where = `${step.name} → ${stepName(file, link.to)}`;
        events.set(link.event, [...(events.get(link.event) ?? []), where]);
      }
      if (link.on === "after")
        timers.push(
          `${step.name}: after ${(link.after ?? 0) / 1000} s → ${stepName(file, link.to)}`,
        );
    }
  return {
    events: [...events].map(([what, where]) => ({ what, where })),
    timers,
    endings: steps.filter((step) => step.ends).map((step) => step.name),
  };
}
