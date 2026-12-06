// The packet's README: what it is, how to run it, the screens and states, and what the
// implementer's app must supply, in plain words.
import { allScreens } from "../model/edit.js";
import type { DesignFile } from "../model/types.js";
import { behaviours, type StepFacts, stepName } from "./flow.js";
import { journeysReadme } from "./journeys.js";

export type ReadmeFacts = {
  readonly title: string;
  readonly version: number;
  readonly components: ReadonlyMap<string, string>;
  readonly steps: readonly StepFacts[];
  readonly notCarried: readonly string[];
  readonly fonts: readonly string[];
  readonly pictures: number;
};

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

function screensTable(file: DesignFile, components: ReadonlyMap<string, string>): string[] {
  const start = file.start?.screen ?? allScreens(file)[0]?.id;
  return [
    "| Screen | Component | Size | States |",
    "| --- | --- | --- | --- |",
    ...allScreens(file).map((screen) => {
      const states = ["Default", ...(screen.states ?? []).map((state) => state.name)].join(", ");
      const size = `${screen.w} × ${screen.h === "hug" ? "its content" : screen.h}`;
      const name = `${screen.name}${screen.id === start ? " (start)" : ""}`;
      return `| ${cell(name)} | \`${components.get(screen.id)}\` (\`${screen.id}\`) | ${size} | ${cell(states)} |`;
    }),
  ];
}

function supply(file: DesignFile, steps: readonly StepFacts[]): string[] {
  const { events, timers, endings } = behaviours(file, steps);
  const keyboards = steps.flatMap((step) => {
    const state = step.screen.states?.find((item) => item.id === step.state);
    return state?.keyboard
      ? [
          `${step.name}${typeof state.keyboard === "string" ? ` (field \`${state.keyboard}\`)` : ""}`,
        ]
      : [];
  });
  const lines = ["## What your app supplies", ""];
  if (events.length)
    lines.push(
      "**Outside events.** The flow waits for these; the design can't make them happen. Raise one where your app learns of it:",
      "",
      "```js",
      `window.dispatchEvent(new CustomEvent("screens:event", { detail: ${JSON.stringify(events[0]?.what ?? "")} }));`,
      "```",
      "",
      ...events.map((event) => `- **${event.what}**: ${groupedWays(event.where).join("; ")}.`),
      "",
    );
  if (timers.length)
    lines.push(
      "**Timers.** The app runs these itself; your real work (a request, a scan) takes their place:",
      "",
      ...timers.map((line) => `- ${line}.`),
      "",
    );
  if (keyboards.length)
    lines.push(
      "**Keyboard.** These states show the on-screen keyboard; focus the field and let the system draw it:",
      "",
      ...keyboards.map((line) => `- ${line}.`),
      "",
    );
  lines.push(
    "**Typing.** A field keeps what was typed under its name (Remember as in Screens), and words that show a remembered value read it from `values`.",
    "",
  );
  if (endings.length) lines.push(`**Endings.** The flow may stop at ${endings.join(", ")}.`, "");
  if (!events.length && !timers.length)
    lines.push("Everything moves on by a press; no outside events or timers.", "");
  return lines;
}

/**
 * "Welcome · Default → Welcome · pair-return; Welcome · probing → Welcome · pair-return; …" as
 * "from any of 17 Welcome states → Welcome · pair-return": the few real ways stay readable.
 */
export function groupedWays(where: readonly string[]): string[] {
  const byTarget = new Map<string, string[]>();
  for (const way of where) {
    const [from = way, to = ""] = way.split(" → ");
    byTarget.set(to, [...(byTarget.get(to) ?? []), from]);
  }
  return [...byTarget].flatMap(([to, froms]) => {
    const screens = new Set(froms.map((from) => from.split(" · ")[0]));
    const [screen] = [...screens];
    if (froms.length >= 3 && screens.size === 1 && screen)
      return [`from any of ${froms.length} ${screen} states → ${to}`];
    return froms.map((from) => (to ? `${from} → ${to}` : from));
  });
}

export function readme(file: DesignFile, facts: ReadmeFacts): string {
  const start = file.start ? stepName(file, file.start) : (allScreens(file)[0]?.name ?? "");
  const modes = file.tokens.modes;
  return [
    `# ${facts.title}: code packet`,
    "",
    `Printed by Screens from ${facts.title}, Version ${facts.version}. Each screen is a React component with its own CSS, printed from the same layers and styles Screens draws, and the app plays the flow as Screens' Try it does, from ${start}.`,
    "",
    "## Run it",
    "",
    "```sh",
    "cd app",
    "npm install",
    "npm run dev      # open the address it prints (127.0.0.1:5173)",
    "npm run build    # a static site in app/dist",
    "```",
    ...(file.journeys?.length
      ? [
          "",
          "Then the journeys, from the packet's own folder (one level up from `app/`):",
          "",
          "```sh",
          "npm install                    # Playwright's test runner",
          "npx playwright install chromium   # Playwright's own Chromium; quick if it is already there",
          "npm test                       # starts the app on 127.0.0.1:5173 if it isn't running, then plays each journey",
          "```",
          "",
          "Timers run on Playwright's page clock (`page.clock`), so a 2-second wait takes no time.",
        ]
      : []),
    "",
    `Open any step by its address: \`/?screen=<id>&state=<id>\`. Add \`&mode=${modes[1] ?? modes[0] ?? "light"}\` for another mode (${modes.join(", ")}), \`&bare\` to hide the flow panel, \`&still\` to keep the working dots at rest. The browser's Back goes back a step.`,
    "",
    "## Screens and states",
    "",
    ...screensTable(file, facts.components),
    "",
    "A screen takes `state`, `mode`, `values`, `onPress(layer)` and `onType(key, value)`. Every layer carries `data-testid` with its layer ID; a pressed layer is a `<button>`, a field an `<input>`. The shown screen's root carries `data-screen` and `data-state`.",
    "",
    ...supply(file, facts.steps),
    "## Inside",
    "",
    "- `app/`: the React app (Vite). `src/screens/` holds one component and one CSS file per screen; `src/flow.ts` the links at every step; `src/runtime.ts` how they play; `src/fixtures.json` the sample data.",
    `- \`tokens/\`: the design tokens. \`${modes.map((mode) => `${mode}.tokens.json`).join("`, `")}\` (W3C design-tokens format) are the source; \`css/tokens.css\` the CSS variables per mode; \`android/\` (\`values/\`, \`values-night/\`: colours, dimens, a type style per text style) and \`ios/\` (\`Tokens.swift\`, \`Colors.xcassets\` with light and dark) printed from them with Style Dictionary.`,
    `- \`assets/\`: ${facts.pictures ? "the pictures, named by their content, and " : ""}the fonts${facts.fonts.length ? ` (${facts.fonts.join(", ")})` : ""} with their SIL Open Font Licences. Android and iOS need fonts as TTF or OTF; these are WOFF2 for the web.`,
    "- `design/`: what each screen and state looks like in each mode, as Screens draws it (`<screen>/<state>-<mode>.png`): the visual target.",
    "- `spec.json`: the same screens as a platform-neutral spec for native teams: each state's layer tree (tokens by name), the links, events and timers.",
    "",
    ...(facts.notCarried.length
      ? ["## Not carried", "", ...facts.notCarried.map((line) => `- ${line}`), ""]
      : []),
    journeysReadme(file),
  ].join("\n");
}
