import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { buildPacket } from "../src/export/packet.js";
import { looksPressable } from "../src/model/findings.js";
import { journeyTest } from "../src/model/journey-tests.js";
import { replay } from "../src/model/journeys.js";
import { back, follow, press, resolveTransition, startPlay, typed } from "../src/model/play.js";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile, Journey, Page, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { Art } from "../ui/art/Art.js";

function twoScreenFile(): DesignFile {
  const base = blankFile("neutral");
  const page = base.pages[0] as Page;
  const home: Screen = {
    ...(page.screens[0] as Screen),
    id: "home",
    name: "Home",
    root: {
      id: "root",
      type: "frame",
      fill: "{color.ground}",
      pad: "{space.6}",
      gap: "{space.4}",
      children: [
        { id: "open-sheet", type: "frame", name: "Open Sheet", children: [] },
        { id: "go-detail", type: "frame", name: "Go Detail", children: [] },
        { id: "dark-toggle", type: "switch", remember: "darkMode", value: "off" },
        { id: "vol", type: "slider", remember: "volume", value: "40" },
        {
          id: "range",
          type: "segmented",
          remember: "period",
          labels: ["Day", "Week", "Month"],
          value: "Day",
        },
        { id: "readout", type: "text", text: "Day", shows: "period" },
      ],
    },
  };
  const sheet: Screen = {
    ...home,
    id: "sheet",
    name: "Options",
    x: 440,
    under: { screen: "home" },
    root: {
      id: "root",
      type: "frame",
      children: [{ id: "panel", type: "frame", overlay: "bottom", children: [] }],
    },
  };
  const detail: Screen = {
    ...home,
    id: "detail",
    name: "Detail",
    x: 880,
    root: { id: "root", type: "frame", fill: "{color.ground}", children: [] },
  };
  return {
    ...base,
    pages: [{ ...page, screens: [home, sheet, detail] }],
    links: [
      { from: { screen: "home", layer: "open-sheet" }, to: { screen: "sheet" } },
      {
        from: { screen: "home", layer: "go-detail" },
        transition: "pop",
        to: { screen: "detail" },
      },
      {
        from: { screen: "home", layer: "range" },
        label: "Month",
        to: { screen: "detail" },
      },
    ],
    start: { screen: "home" },
  };
}

describe("alive Try it transitions and interactive controls", () => {
  test("validates Link.transition and interactive controls (switch, slider, segmented)", () => {
    const file = twoScreenFile();
    const checked = checkFile(file);
    expect(checked.ok ? [] : checked.problems).toEqual([]);

    const badTransition: DesignFile = {
      ...file,
      links: [
        {
          from: { screen: "home", layer: "go-detail" },
          transition: "wipe" as never,
          to: { screen: "detail" },
        },
      ],
    };
    expect(checkFile(badTransition).ok).toBe(false);
  });

  test("smart transition defaults and exact reverse-on-back via parallel stack", () => {
    const file = twoScreenFile();
    expect(resolveTransition(file, { screen: "home" }, { screen: "sheet" })).toBe("sheet");
    expect(resolveTransition(file, { screen: "home" }, { screen: "detail" })).toBe("push");
    expect(resolveTransition(file, { screen: "home" }, { screen: "home" })).toBe("fade");

    const s0 = startPlay(file);
    if (!s0) throw new Error("expected play state");

    // Auto-resolved sheet forward, then reverse sheet on back
    const s1 = press(file, s0, "open-sheet");
    expect(s1.step.screen).toBe("sheet");
    expect(s1.transition).toEqual({ kind: "sheet", dir: "forward", from: { screen: "home" } });
    expect(s1.via).toEqual(["sheet"]);

    const s2 = back(s1);
    expect(s2.step.screen).toBe("home");
    expect(s2.transition).toEqual({ kind: "sheet", dir: "back", from: { screen: "sheet" } });
    expect(s2.via).toEqual([]);

    // Explicit pop transition forward, then pop back
    const link = file.links?.[1];
    if (!link) throw new Error("expected link");
    const s3 = follow(file, s0, link);
    expect(s3.transition).toEqual({ kind: "pop", dir: "forward", from: { screen: "home" } });
    const s4 = back(s3);
    expect(s4.transition).toEqual({ kind: "pop", dir: "back", from: { screen: "detail" } });

    // Segmented per-label link navigation: unlinked tab stays on Home, labeled tab navigates
    const sStay = press(file, s0, "range", undefined, "Week");
    expect(sStay.step.screen).toBe("home");
    const s5 = press(file, s0, "range", undefined, "Month");
    expect(s5.step.screen).toBe("detail");
  });

  test("interactive controls work with Journeys, { shows } bindings, findings, Art, and React export", async () => {
    const file = twoScreenFile();
    const home = file.pages[0]?.screens[0];
    if (!home) throw new Error("missing home");
    for (const child of home.root.children ?? []) {
      if (child.type === "switch" || child.type === "slider" || child.type === "segmented")
        expect(looksPressable(child, false)).toBe(false);
    }

    // Journey replay updates switch, slider, segmented via remembered names and checks { shows }
    const journey: Journey = {
      id: "j1",
      name: "Controls",
      from: { screen: "home" },
      steps: [
        { type: "on", into: "darkMode" },
        { type: "75", into: "volume" },
        { type: "Week", into: "period" },
        { expect: { screen: "home", layer: "dark-toggle", text: "on" } },
        { expect: { screen: "home", layer: "vol", text: "75" } },
        { expect: { screen: "home", layer: "readout", text: "Week" } },
      ],
    };
    expect(replay(file, journey)).toEqual({ passed: true, steps: 6 });

    // Playwright export emits switch/slider/segmented interactions & assertions (not .fill on buttons)
    const spec = journeyTest(file, journey);
    expect(spec).toContain('getAttribute("aria-checked")');
    expect(spec).toContain('toHaveAttribute("aria-checked", "true")');
    expect(spec).toContain('getByRole("tab", { name: "Week", exact: true }).click()');
    expect(spec).toContain('getByTestId("vol").fill("75")');
    expect(spec).toContain('getByTestId("vol")).toHaveValue("75")');

    // Live Art renders controls with current PlayState values
    const s0 = startPlay(file);
    if (!s0) throw new Error("missing play state");
    const live = typed(typed(s0, "darkMode", "on"), "period", "Month");
    const html = renderToStaticMarkup(
      <Art
        file={file}
        screen={home}
        mode="light"
        assetUrl={() => undefined}
        play={{
          pressable: new Set(),
          onPress: () => {},
          values: live.values,
          onType: () => {},
        }}
      />,
    );
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('type="range"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain("Month");

    // Exported React packet includes switch, range slider, and segmented tablist
    const packet = await buildPacket({
      doc: file,
      title: "Alive",
      version: 1,
      picture: () => undefined,
      font: () => undefined,
    });
    const tsx = String(packet.files.find((f) => f.path.endsWith("Home.tsx"))?.data ?? "");
    const base = String(packet.files.find((f) => f.path.endsWith("base.css"))?.data ?? "");
    expect(tsx).toContain('role="switch"');
    expect(tsx).toContain('className="screens-switch-thumb"');
    expect(tsx).toContain('className="screens-slider-track"');
    expect(tsx).toContain('className="screens-slider-fill"');
    expect(tsx).toContain('className="screens-slider-input"');
    expect(tsx).toContain('type="range"');
    expect(tsx).toContain('role="tablist"');
    expect(tsx).toContain('className="screens-segmented-item"');
    expect(base).toContain(".screens-switch-thumb");
    expect(base).toContain(".screens-slider-track");
    expect(base).toContain(".screens-segmented-item");
  });

  test("compact switch, scaled slider, and pill-chip segmented render faithfully in Art and React export", async () => {
    const file = twoScreenFile();
    const page = file.pages[0];
    const home = page?.screens[0];
    if (!page || !home) throw new Error("missing home");
    const styledScreen = {
      ...home,
      root: {
        ...home.root,
        children: [
          { id: "sw", type: "switch" as const, w: 34, h: 20, pad: 3, value: "on" },
          { id: "sl", type: "slider" as const, w: 150, h: 20, value: "50" },
          {
            id: "seg",
            type: "segmented" as const,
            fill: "transparent",
            radius: 999,
            labels: ["Dark", "Light"],
            value: "Dark",
          },
        ],
      },
    };
    const styledFile = { ...file, pages: [{ ...page, screens: [styledScreen] }] };
    const html = renderToStaticMarkup(
      <Art file={styledFile} screen={styledScreen} mode="light" assetUrl={() => undefined} />,
    );
    expect(html).toContain("height:4px");
    expect(html).toContain("width:14px;height:14px");
    expect(html).toContain('data-chips="true"');
    expect(html).toContain("border-radius:999px");

    const packet = await buildPacket({
      doc: styledFile,
      title: "Compact",
      version: 1,
      picture: () => undefined,
      font: () => undefined,
    });
    const tsx = String(packet.files.find((f) => f.path.endsWith("Home.tsx"))?.data ?? "");
    expect(tsx).toContain("height: 4");
    expect(tsx).toContain("width: 14, height: 14");
    expect(tsx).toContain('data-chips=""');
    expect(tsx).toContain("borderRadius: 999");
  });
});
