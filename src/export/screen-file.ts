// A screen's two printed files: its component (TSX) and its stylesheet.
import { pictureIds } from "../model/picture-modes.js";
import type { DesignFile, Screen } from "../model/types.js";
import { commentText, literal } from "./names.js";
import { exportTree, printScreenCss, screenStyles, statesOf } from "./screen-css.js";
import { type Helpers, pressesOf, printBody } from "./tsx.js";
import { unite } from "./union.js";

export type PrintedScreen = {
  readonly component: string;
  readonly tsx: string;
  readonly css: string;
  readonly families: ReadonlySet<string>;
  readonly icons: ReadonlySet<string>;
  readonly pictures: ReadonlySet<string>;
};

const fromUi: readonly Helpers[] = [
  "Icon",
  "Dots",
  "Chart",
  "copy",
  "fill",
  "rows",
  "pressKeys",
  "scrolled",
];

function used(file: DesignFile, screen: Screen, states: readonly string[]) {
  const icons = new Set<string>();
  const pictures = new Set<string>();
  for (const state of states) {
    const visit = (node: ReturnType<typeof exportTree>) => {
      if (node.hidden === true) return;
      if (node.type === "icon" && typeof node.icon === "string") icons.add(node.icon);
      if (node.type === "image")
        for (const id of pictureIds(node.src)) if (file.assets?.[id]) pictures.add(id);
      for (const child of node.children ?? []) visit(child);
    };
    visit(exportTree(file, screen, state));
  }
  return { icons, pictures };
}

export function printScreen(
  file: DesignFile,
  screen: Screen,
  names: { readonly component: string; readonly frame: string },
): PrintedScreen {
  const states = statesOf(screen);
  const styles = screenStyles(file, screen, names.frame);
  const tree = unite(states.map((state) => ({ state, node: exportTree(file, screen, state) })));
  const { icons, pictures } = used(file, screen, states);
  const body = printBody(
    {
      file,
      screen,
      styles,
      presses: pressesOf(file, screen, states),
      pictures: new Map([...pictures].map((id) => [id, id])),
    },
    tree,
    states,
  );
  const { component } = names;
  const type = `${component}State`;
  const uiImports = fromUi.filter((name) => body.uses.has(name));
  const stateNames = (screen.states ?? []).map((item) => item.name);
  const size = `${screen.w}×${screen.h === "hug" ? "auto" : screen.h}`;
  const mode = screen.mode ? `data-mode=${literal(screen.mode)}` : "data-mode={mode}";
  const tsx = [
    `// ${commentText(screen.name)}: printed by Screens. Printing the packet again replaces this file.`,
    ...(body.uses.has("rows") ? ['import { Fragment } from "react";'] : []),
    ...(body.uses.has("pictures") ? ['import { pictures } from "../pictures";'] : []),
    `import { ${["type ScreenProps", ...uiImports].join(", ")} } from "../ui";`,
    `import "./${component}.css";`,
    "",
    `export const ${lower(component)}States = ${JSON.stringify(states)} as const;`,
    `export type ${type} = (typeof ${lower(component)}States)[number];`,
    "",
    `/** ${commentText(screen.name)}, ${size}. States: Default${stateNames.map((name) => `, ${commentText(name)}`).join("")}. */`,
    `export function ${component}({`,
    '  state = "default",',
    `  mode = ${literal(screen.mode ?? file.tokens.modes[0] ?? "light")},`,
    "  values = {},",
    "  onPress = () => {},",
    "  onType = () => {},",
    `}: ScreenProps<${type}>) {`,
    ...(body.uses.has("is")
      ? [`  const is = (...names: ${type}[]) => names.includes(state);`]
      : []),
    ...(body.uses.has("at")
      ? [
          `  const at = <T,>(byState: Partial<Record<${type}, T>>, otherwise: T): T =>`,
          "    state in byState ? (byState[state] as T) : otherwise;",
        ]
      : []),
    "  return (",
    `    <div className=${literal(names.frame)} data-screen=${literal(screen.id)} data-state={state} ${mode}>`,
    ...body.lines,
    "    </div>",
    "  );",
    "}",
    "",
  ].join("\n");
  return {
    component,
    tsx,
    css: printScreenCss(screen, styles),
    families: styles.families,
    icons,
    pictures,
  };
}

const lower = (name: string) => name[0]?.toLowerCase() + name.slice(1);
