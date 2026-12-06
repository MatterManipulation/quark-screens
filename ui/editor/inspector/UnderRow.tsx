// "Drawn over": the screen (and state) a sheet or menu is drawn over. In a state it is that
// state's own; Default's is the screen's. Only screens of the same width, and never one that
// would end up beneath itself, are offered.
import { MenuField } from "@matter/ui";
import { allScreens } from "../../../src/model/edit.js";
import type { DesignFile, Destination, Screen } from "../../../src/model/types.js";
import { underOf, underProblems } from "../../../src/model/under.js";
import { Row } from "./parts.js";
import type { Apply } from "./target.js";

type Option = { readonly value: string; readonly label: string; readonly group?: string };

const key = (to: Destination | undefined) => (to ? `${to.screen}:${to.state ?? ""}` : "");

function placeOf(value: string): Destination | null {
  if (!value) return null;
  const [screen = "", state = ""] = value.split(":");
  return { screen, ...(state && { state }) };
}

/** Where `screen` (in `state`) may be drawn over: every step the file's own check accepts
 * there (same width, no loop, not too deep). */
export function underOptions(doc: DesignFile, screen: Screen, state?: string): readonly Option[] {
  const all = allScreens(doc);
  const at = `screens/${screen.id}${state ? `/${state}` : ""}`;
  const fits = (under: Destination) => {
    const tried: Screen =
      state === undefined
        ? { ...screen, under }
        : {
            ...screen,
            states: screen.states?.map((item) => (item.id === state ? { ...item, under } : item)),
          };
    const screens = new Map(all.map((item) => [item.id, item.id === screen.id ? tried : item]));
    return !underProblems(screens).some((problem) => problem.at === at);
  };
  return doc.pages.flatMap((page) =>
    page.screens
      .filter((other) => other.w === screen.w)
      .flatMap((other) =>
        [undefined, ...(other.states ?? []).map((item) => item.id)].map((step) => ({
          other,
          under: { screen: other.id, ...(step && { state: step }) } as Destination,
        })),
      )
      .filter(({ under }) => fits(under))
      .map(({ other, under }) => ({
        value: key(under),
        label: stepName(other, under.state),
        ...(doc.pages.length > 1 && { group: page.name }),
      })),
  );
}

const stepName = (screen: Screen, state?: string) => {
  const step = state && (screen.states?.find((item) => item.id === state)?.name ?? state);
  return step ? `${screen.name} · ${step}` : screen.name;
};

export function UnderRow({
  doc,
  screen,
  state,
  apply,
}: {
  doc: DesignFile;
  screen: Screen;
  state: string | undefined;
  apply: Apply;
}) {
  const own = state ? screen.states?.find((item) => item.id === state)?.under : screen.under;
  const shown = underOf(screen, state);
  const options = underOptions(doc, screen, state);
  // Nothing to offer and nothing set: no row.
  if (!options.length && !shown) return null;
  const none: Option = {
    value: "",
    label: state && screen.under ? "As in Default" : "Nothing",
  };
  const name = (to: Destination) => {
    const target = allScreens(doc).find((item) => item.id === to.screen);
    return target ? stepName(target, to.state) : to.screen;
  };
  return (
    <Row label="Drawn over">
      <MenuField
        size="sm"
        label="Drawn over"
        className="screens-insp-menu screens-insp-wide"
        value={key(own)}
        options={[none, ...options]}
        onChange={(value) => {
          const under = placeOf(value);
          const label = under ? `Draw over ${name(under)}` : "Draw over nothing";
          apply(
            [
              state
                ? { op: "state", screen: screen.id, id: state, under }
                : { op: "screen", id: screen.id, under },
            ],
            label,
          );
        }}
      />
    </Row>
  );
}
