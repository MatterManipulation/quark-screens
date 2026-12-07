// The packet app's page: it plays the flow from the address (?screen=&state=), keeps each
// step in the browser's history so Back goes back, runs timers, and takes outside events as
// a window "screens:event" with the event's name (or a way on's words) in detail.

export const appTsx = `import { useEffect, useRef, useState } from "react";
import { flow, modes, screens } from "./flow";
import { back, ends, follow, keyOf, type Play, press, type Step, start, timer, typed, waits } from "./runtime";

const params = new URLSearchParams(location.search);
/** ?bare: the screen alone. ?still: the working dots at rest, as in a picture. */
const bare = params.has("bare");
const still = params.has("still");

function fromAddress(): Step | undefined {
  const here = new URLSearchParams(location.search);
  const screen = here.get("screen");
  return screen && screens[screen] ? { screen, state: here.get("state") ?? "default" } : undefined;
}

function address(step: Step): string {
  const here = new URLSearchParams(location.search);
  here.set("screen", step.screen);
  if (step.state === "default") here.delete("state");
  else here.set("state", step.state);
  return \`?\${here}\`;
}

/** An outside event by name, or a way on without a layer by its words. */
function outside(play: Play, words: string): Play {
  const link = waits(flow, play).find((item) => item.event === words || item.words === words);
  return link ? follow(play, link) : play;
}

function firstMode(): string {
  const asked = params.get("mode");
  if (asked && modes.includes(asked)) return asked;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches && modes.includes("dark");
  return dark ? "dark" : (modes[0] ?? "light");
}

export function App() {
  const [play, setPlay] = useState(() => start(flow, fromAddress()));
  const [mode, setMode] = useState(firstMode);
  const placed = useRef(false);

  // Each step is an entry in the browser's history.
  useEffect(() => {
    const url = address(play.step);
    const first = !placed.current;
    placed.current = true;
    if (location.search === url) return;
    if (first) history.replaceState(null, "", url);
    else history.pushState(null, "", url);
  }, [play.step]);

  useEffect(() => {
    const onPop = () =>
      setPlay((now) => {
        const at = fromAddress();
        if (!at || keyOf(at) === keyOf(now.step)) return now;
        const previous = now.history.at(-1);
        if (previous && keyOf(previous) === keyOf(at)) return back(now);
        return { ...now, step: at, history: [...now.history, now.step], visit: now.visit + 1 };
      });
    const onEvent = (event: Event) => {
      const words = (event as CustomEvent<unknown>).detail;
      if (typeof words === "string") setPlay((now) => outside(now, words));
    };
    addEventListener("popstate", onPop);
    addEventListener("screens:event", onEvent);
    return () => {
      removeEventListener("popstate", onPop);
      removeEventListener("screens:event", onEvent);
    };
  }, []);

  // The soonest timer of this arrival moves the flow on; a later arrival arms its own.
  useEffect(() => {
    const link = timer(flow, play);
    if (!link) return;
    const visit = play.visit;
    const id = setTimeout(
      () => setPlay((now) => (now.visit === visit ? follow(now, link) : now)),
      link.after ?? 0,
    );
    return () => clearTimeout(id);
  }, [play.visit, play.finished]);

  const entry = screens[play.step.screen];
  if (!entry) return null;
  const Screen = entry.component;
  const soon = timer(flow, play);
  return (
    <div className="screens-app" data-still={still || undefined}>
      <Screen
        state={play.step.state}
        mode={mode}
        values={play.values}
        onPress={(layer: string, label?: string) => setPlay((now) => press(flow, now, layer, label))}
        onType={(key: string, value: string) => setPlay((now) => typed(now, key, value))}
      />
      {!bare && (
        <aside className="screens-panel" aria-label="Flow">
          <h2>
            {entry.name} · {entry.states[play.step.state] ?? play.step.state}
          </h2>
          {play.finished ? <p>Finished.</p> : ends(flow, play) ? <p>An ending.</p> : null}
          {soon && <p>Moves on after {(soon.after ?? 0) / 1000} s.</p>}
          {waits(flow, play).map((link) => (
            <button
              key={link.words}
              type="button"
              onClick={() => dispatchEvent(new CustomEvent("screens:event", { detail: link.event ?? link.words }))}
            >
              {link.words}
            </button>
          ))}
          {play.history.length > 0 && (
            <button type="button" onClick={() => history.back()}>
              Back
            </button>
          )}
          <button type="button" onClick={() => setPlay(start(flow))}>
            Start again
          </button>
          {modes.length > 1 &&
            modes.map((name) => (
              <button key={name} type="button" aria-pressed={name === mode} onClick={() => setMode(name)}>
                {name}
              </button>
            ))}
        </aside>
      )}
    </div>
  );
}
`;

export const mainTsx = `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../tokens/css/tokens.css";
import "./styles/fonts.css";
import "./styles/base.css";
import { App } from "./App";

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
`;

export function indexHtml(title: string): string {
  const safe = title.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safe}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
}

export function appPackageJson(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "screens-app";
  return `${JSON.stringify(
    {
      name: slug,
      private: true,
      type: "module",
      scripts: { dev: "vite", build: "vite build", preview: "vite preview", check: "tsc --noEmit" },
      dependencies: { react: "^19.2.0", "react-dom": "^19.2.0" },
      devDependencies: {
        "@types/react": "^19.2.0",
        "@types/react-dom": "^19.2.0",
        typescript: "^5.9.0",
        vite: "^7.2.0",
      },
    },
    null,
    2,
  )}\n`;
}

export const tsconfigJson = `${JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      lib: ["ES2023", "DOM", "DOM.Iterable"],
      module: "ESNext",
      moduleResolution: "Bundler",
      jsx: "react-jsx",
      strict: true,
      resolveJsonModule: true,
      skipLibCheck: true,
      noEmit: true,
      types: ["vite/client"],
    },
    include: ["src"],
  },
  null,
  2,
)}\n`;

export const viteConfig = `import { defineConfig } from "vite";

// Pictures, fonts and tokens sit beside app/, in the packet. It serves this computer only.
export default defineConfig({
  server: { host: "127.0.0.1", port: 5173, fs: { allow: [".."] } },
  preview: { host: "127.0.0.1" },
  esbuild: { jsx: "automatic" },
});
`;

/** Playwright's settings for the journey tests: it starts the app and opens it. */
export const playwrightConfig = `import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  use: { baseURL: "http://127.0.0.1:5173" },
  webServer: {
    command: "npm --prefix app run dev -- --host 127.0.0.1 --port 5173 --strictPort",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: true,
  },
});
`;

/** The packet folder's own package: Playwright's test runner for the journeys. */
export function testsPackageJson(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "screens-app";
  return `${JSON.stringify(
    {
      name: `${slug}-journeys`,
      private: true,
      type: "module",
      scripts: { test: "playwright test", "install-browser": "playwright install chromium" },
      devDependencies: { "@playwright/test": "^1.56.0" },
    },
    null,
    2,
  )}\n`;
}
