// A sheet or menu over another screen: a screen, or one of its states, names a screen (and
// its state) drawn beneath it at the same size. Art draws the chain bottom first; every
// viewer (board, Try it, look, card) shares it.
import type { DesignFile, Destination, Screen } from "./types.js";

/** Screens drawn beneath one another at most: a sheet over a menu over a page. */
export const maxUnder = 4;

/** What a step draws beneath it: its state's own, else its screen's. */
export function underOf(screen: Screen, state?: string): Destination | undefined {
  const own = state ? screen.states?.find((item) => item.id === state)?.under : undefined;
  return own ?? screen.under;
}

export type Beneath = { readonly screen: Screen; readonly state?: string };

/** The screens beneath a step, nearest first; stops at a missing screen or a loop. */
export function underChain(
  find: (id: string) => Screen | undefined,
  screen: Screen,
  state?: string,
): readonly Beneath[] {
  const chain: Beneath[] = [];
  const seen = new Set([`${screen.id}:${state ?? ""}`]);
  let next = underOf(screen, state);
  while (next && chain.length < maxUnder) {
    const key = `${next.screen}:${next.state ?? ""}`;
    const found = find(next.screen);
    if (!found || seen.has(key)) break;
    seen.add(key);
    chain.push({ screen: found, ...(next.state && { state: next.state }) });
    next = underOf(found, next.state);
  }
  return chain;
}

const words = (screen: Screen, state?: string) =>
  state
    ? `${screen.name} (${screen.states?.find((s) => s.id === state)?.name ?? state})`
    : screen.name;

/** Problems with what screens and states draw beneath them: a missing screen or state, another
 * width, a loop, too deep. `at` is the screen (or state) that names it. */
export function underProblems(
  screens: ReadonlyMap<string, Screen>,
): readonly { readonly at: string; readonly message: string }[] {
  const problems: { at: string; message: string }[] = [];
  const steps = [...screens.values()].flatMap((screen) => [
    { screen, state: undefined as string | undefined, under: screen.under },
    // Checked before being trusted: a file read from disk may hold anything here.
    ...(Array.isArray(screen.states) ? screen.states : [])
      .filter((state) => typeof state === "object" && state !== null)
      .map((state) => ({ screen, state: state.id, under: state.under })),
  ]);
  for (const { screen, state, under } of steps) {
    if (under === undefined) continue;
    const at = `screens/${screen.id}${state ? `/${state}` : ""}`;
    const shape = under as { screen?: unknown; state?: unknown } | null;
    if (
      typeof shape !== "object" ||
      shape === null ||
      typeof shape.screen !== "string" ||
      (shape.state !== undefined && typeof shape.state !== "string")
    ) {
      problems.push({ at, message: "under: give { screen, state? }." });
      continue;
    }
    const target = screens.get(under.screen);
    if (!target) {
      problems.push({ at, message: `under.screen: ${under.screen} isn't in the file.` });
      continue;
    }
    if (under.state !== undefined && !target.states?.some((item) => item.id === under.state)) {
      problems.push({
        at,
        message: `under.state: ${under.state} isn't a state of ${target.name}.`,
      });
      continue;
    }
    if (target.w !== screen.w) {
      problems.push({
        at,
        message: `under: ${target.name} is ${target.w} px wide, ${screen.name} ${screen.w}; draw over a screen of the same width.`,
      });
      continue;
    }
    // Walk down from here: coming back to a step already drawn is a loop.
    const seen = new Set([`${screen.id}:${state ?? ""}`]);
    let next: typeof under | undefined = under;
    let depth = 0;
    while (next) {
      const key = `${next.screen}:${next.state ?? ""}`;
      const found = screens.get(next.screen);
      if (seen.has(key)) {
        problems.push({
          at,
          message: `under: ${words(screen, state)} would be drawn beneath itself.`,
        });
        break;
      }
      if (!found) break;
      if (++depth > maxUnder) {
        problems.push({ at, message: `under: up to ${maxUnder} screens beneath one another.` });
        break;
      }
      seen.add(key);
      next = underOf(found, next.state);
    }
  }
  return problems;
}

/** Every screen a picture of `screen` needs: itself and those drawn beneath any of its states. */
export function screensBeneath(file: DesignFile, screen: Screen): readonly Screen[] {
  const find = (id: string) =>
    file.pages.flatMap((page) => page.screens).find((item) => item.id === id);
  const states = [undefined, ...(screen.states ?? []).map((item) => item.id)];
  const found = new Map<string, Screen>();
  for (const state of states)
    for (const { screen: beneath } of underChain(find, screen, state))
      if (beneath.id !== screen.id) found.set(beneath.id, beneath);
  return [...found.values()];
}

/** The screens that share one width with `id`, itself first: those it (or a state of it) is drawn
 * over, those drawn over it, and so on through them, on any page. */
export function sameWidthAs(screens: readonly Screen[], id: string): readonly Screen[] {
  const beneath = (screen: Screen) =>
    [screen.under, ...(screen.states ?? []).map((state) => state.under)].flatMap((under) =>
      under ? [under.screen] : [],
    );
  const found = new Set([id]);
  for (const at of found)
    for (const screen of screens) {
      if (screen.id === at) for (const under of beneath(screen)) found.add(under);
      else if (beneath(screen).includes(at)) found.add(screen.id);
    }
  return [...found].flatMap((at) => screens.find((screen) => screen.id === at) ?? []);
}

/** The file with every `under` that `gone` matches taken away, and the names of who lost one. */
export function dropUnder(
  file: DesignFile,
  gone: (under: Destination) => boolean,
): { readonly file: DesignFile; readonly cleared: readonly string[] } {
  const cleared: string[] = [];
  const pages = file.pages.map((page) => ({
    ...page,
    screens: page.screens.map((screen) => {
      const { under, ...rest } = screen;
      const own = under && gone(under);
      if (own) cleared.push(screen.name);
      const states = screen.states?.map((state) => {
        if (!state.under || !gone(state.under)) return state;
        cleared.push(words(screen, state.id));
        const { under: _u, ...kept } = state;
        return kept;
      });
      return { ...(own ? rest : screen), ...(states && { states }) };
    }),
  }));
  return cleared.length ? { file: { ...file, pages }, cleared } : { file, cleared };
}
