// Journeys as tests for the code packet: each journey printed as a plain Playwright test
// against the exported app. The packet installs nothing; the README section says how to run
// them and what the app must mark (see `contract` below, the one place it is written).

import { shownTree } from "./data.js";
import { screenById } from "./edit.js";
import { fieldIn, seconds, stepName } from "./journeys.js";
import type { Step } from "./routes.js";
import { findNode } from "./states.js";
import type { DesignFile, Expectation, Journey, JourneyStep } from "./types.js";

/** What the tests ask of the exported app. */
export const contract = {
  /** The shown screen's root carries data-screen and data-state ("default" in Default). */
  screen: (step: Step) =>
    `[data-screen=${JSON.stringify(step.screen)}][data-state=${JSON.stringify(step.state ?? "default")}]`,
  /** Every layer carries data-testid = its layer ID. */
  testId: "data-testid",
  /** The app opens at a screen and state from the address. */
  open: (step: Step) =>
    `/?screen=${encodeURIComponent(step.screen)}${step.state ? `&state=${encodeURIComponent(step.state)}` : ""}`,
  /** An outside event arrives as a window event. */
  event: "screens:event",
} as const;

const q = (value: string) => JSON.stringify(value);
const indent = "  ";

function screenOf(step: Step) {
  return `page.locator(${q(contract.screen(step))})`;
}

function expectLines(file: DesignFile, want: Expectation): string[] {
  const step: Step = {
    screen: want.screen,
    ...(want.state && want.state !== "default" && { state: want.state }),
  };
  const lines = [`await expect(${screenOf(step)}).toBeVisible();`];
  if (want.layer) {
    const layer = `${screenOf(step)}.getByTestId(${q(want.layer)})`;
    lines.push(`await expect(${layer}).toBeVisible();`);
    if (want.text !== undefined) {
      const screen = screenById(file, want.screen);
      const tree = screen && shownTree(file, screen, step.state);
      const target = tree && fieldIn(tree, want.layer);
      const kind = target?.id === want.layer ? target.type : undefined;
      if (kind === "field" || kind === "slider")
        lines.push(`await expect(${layer}).toHaveValue(${q(want.text)});`);
      else if (kind === "switch") {
        const wantOn = want.text === "on" || want.text === "true";
        lines.push(`await expect(${layer}).toHaveAttribute("aria-checked", ${q(String(wantOn))});`);
      } else if (kind === "segmented")
        lines.push(
          `await expect(${layer}.getByRole("tab", { selected: true })).toHaveText(${q(want.text)});`,
        );
      else lines.push(`await expect(${layer}).toHaveText(${q(want.text)});`);
    }
  }
  if (want.finished) lines.push("// The flow is finished here.");
  return lines;
}

const fire = (name: string) =>
  `await page.evaluate((name) => window.dispatchEvent(new CustomEvent(${q(contract.event)}, { detail: name })), ${q(name)});`;

function stepLines(file: DesignFile, step: JourneyStep, here: Step): string[] {
  if ("press" in step) {
    // A field's press link goes on Enter, as a form sends: in Try it and in the exported app.
    const screen = screenById(file, here.screen);
    const tree = screen && shownTree(file, screen, here.state);
    const field = tree && findNode(tree, step.press)?.type === "field";
    return [
      `await ${screenOf(here)}.getByTestId(${q(step.press)}).${field ? 'press("Enter")' : "click()"};`,
    ];
  }
  if ("type" in step) {
    const screen = screenById(file, here.screen);
    const tree = screen && shownTree(file, screen, here.state);
    const target = tree && fieldIn(tree, step.into);
    const id = target?.id ?? step.into;
    const loc = `${screenOf(here)}.getByTestId(${q(id)})`;
    if (target?.type === "switch") {
      const wantOn = step.type === "on" || step.type === "true";
      return [
        `if ((await ${loc}.getAttribute("aria-checked")) !== ${q(String(wantOn))}) await ${loc}.click();`,
      ];
    }
    if (target?.type === "segmented") {
      return [`await ${loc}.getByRole("tab", { name: ${q(step.type)}, exact: true }).click();`];
    }
    return [`await ${loc}.fill(${q(step.type)});`];
  }
  if ("event" in step) return [fire(step.event)];
  if ("wait" in step)
    return [`await page.clock.runFor(${Math.round(step.wait)}); // ${seconds(step.wait)}`];
  if ("back" in step) return ["await page.goBack();"];
  return expectLines(file, step.expect);
}

/** One journey as a Playwright test file's text. */
export function journeyTest(file: DesignFile, journey: Journey): string {
  const waits = journey.steps.some((step) => "wait" in step);
  let here: Step = journey.from;
  const body: string[] = [];
  if (waits) body.push("await page.clock.install();");
  body.push(`await page.goto(${q(contract.open(journey.from))});`);
  body.push(`await expect(${screenOf(journey.from)}).toBeVisible();`);
  let lastClickedControl: string | undefined;
  for (const step of journey.steps) {
    // A switch or segmented tab's click already triggers its press link in the exported app.
    if ("press" in step && step.press === lastClickedControl) {
      lastClickedControl = undefined;
      continue;
    }
    body.push(...stepLines(file, step, here));
    lastClickedControl = undefined;
    if ("type" in step) {
      const screen = screenById(file, here.screen);
      const tree = screen && shownTree(file, screen, here.state);
      const target = tree && fieldIn(tree, step.into);
      if (target && (target.type === "switch" || target.type === "segmented"))
        lastClickedControl = target.id;
    }
    if ("expect" in step)
      here = {
        screen: step.expect.screen,
        ...(step.expect.state && step.expect.state !== "default" && { state: step.expect.state }),
      };
  }
  // A comment holds one line, whatever a stored name or screen name holds.
  const said = `${journey.name}: recorded in Screens, from ${stepName(file, journey.from)}.`;
  return [
    `// ${said.replace(/[\r\n\u2028\u2029]+/g, " ")}`,
    'import { expect, test } from "@playwright/test";',
    "",
    `test(${q(journey.name)}, async ({ page }) => {`,
    ...body.map((line) => `${indent}${line}`),
    "});",
    "",
  ].join("\n");
}

/** Every journey as a test file, by path inside the packet. */
export function journeyTests(file: DesignFile): { path: string; text: string }[] {
  return (file.journeys ?? []).map((journey) => ({
    path: `tests/journeys/${journey.id}.spec.ts`,
    text: journeyTest(file, journey),
  }));
}

/** The packet README's section on the journey tests; empty when the file has none. */
export function journeysReadme(file: DesignFile): string {
  const journeys = file.journeys ?? [];
  if (!journeys.length) return "";
  return [
    "## Journeys",
    "",
    "Each journey recorded in Screens is a Playwright test in `tests/journeys/`:",
    "",
    ...journeys.map((journey) => `- ${journey.name} (\`${journey.id}.spec.ts\`)`),
    "",
    "Run them with `npm test` from the packet's folder (see Run it). The tests expect the app to:",
    "",
    "- give every layer `data-testid` with its layer ID;",
    '- mark the shown screen\'s root with `data-screen` and `data-state` (`"default"` in Default);',
    "- open at `/?screen=<id>&state=<id>`;",
    `- take an outside event (and a way on without a layer, by its words) as \`window.dispatchEvent(new CustomEvent("${contract.event}", { detail: name }))\`;`,
    "- go back with the browser's Back, and run timers on the page clock.",
    "",
  ].join("\n");
}
