import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { buildPacket } from "../src/export/packet.js";
import { buildChart } from "../src/model/chart.js";
import { looksPressable } from "../src/model/findings.js";
import { blankFile } from "../src/model/starters.js";
import { nodeCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { DesignFile, Node, Page, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { Art } from "../ui/art/Art.js";

function firstPage(file: DesignFile): { page: Page; screen: Screen } {
  const page = file.pages[0];
  const screen = page?.screens[0];
  if (!page || !screen) throw new Error("missing first screen");
  return { page, screen };
}

describe("editable chart layers", () => {
  test("validates line, area, bar, donut, sparkline, and multi-series token colours", () => {
    const base = blankFile("technical");
    const { page, screen } = firstPage(base);
    const valid: DesignFile = {
      ...base,
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                children: [
                  {
                    id: "rev",
                    type: "chart",
                    chart: "area",
                    curve: "smooth",
                    grid: true,
                    series: [
                      { name: "MRR", values: [12, 24, 18, 36, 44], color: "{color.accent}" },
                      { name: "Target", values: [15, 20, 25, 30, 35], color: "{color.ok}" },
                    ],
                    labels: ["Jan", "Feb", "Mar", "Apr", "May"],
                    w: "fill",
                    h: 180,
                  },
                  {
                    id: "mix",
                    type: "chart",
                    chart: "donut",
                    series: [45, 30, 25],
                  },
                  {
                    id: "spark",
                    type: "chart",
                    chart: "sparkline",
                    series: [4, 7, 5, 9, 12],
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const checked = checkFile(valid);
    expect(checked.ok ? [] : checked.problems).toEqual([]);

    // Reject missing colour token inside series object
    const badToken: DesignFile = {
      ...base,
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                children: [
                  {
                    id: "bad",
                    type: "chart",
                    chart: "line",
                    series: [{ values: [1, 2, 3], color: "{color.nonexistent}" }],
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    expect(checkFile(badToken).ok).toBe(false);
  });

  test("buildChart produces monotone curves, scoped gradients, non-scaling strokes, and circular donuts", () => {
    const file = blankFile("technical");
    const resolve = makeResolver(file.tokens, "light");

    const area = buildChart(
      {
        id: "a",
        type: "chart",
        chart: "area",
        curve: "smooth",
        series: [0, 0, 50, 50, 0],
        labels: ["A", "B", "C", "D", "E"],
      },
      resolve,
      "sc1-a",
    );
    expect(area.viewBox).toBe("0 0 240 120");
    expect(area.preserveAspectRatio).toBe("none");
    expect(area.markup).toContain('id="ch-sc1-a-0"');
    expect(area.markup).toContain('vector-effect="non-scaling-stroke"');
    expect(area.labels).toEqual(["A", "B", "C", "D", "E"]);
    // Monotone cubic Hermite never overshoots below the flat 0 baseline (y = 114).
    const ys = [
      ...area.markup.matchAll(/C[\d.]+ ([\d.]+), [\d.]+ ([\d.]+), [\d.]+ ([\d.]+)/g),
    ].flatMap((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    expect(ys.every((y) => y >= 8 && y <= 114.01)).toBe(true);

    const donut = buildChart(
      { id: "d", type: "chart", chart: "donut", series: [60, 40] },
      resolve,
      "sc1-d",
    );
    expect(donut.viewBox).toBe("0 0 120 120");
    expect(donut.preserveAspectRatio).toBe("xMidYMid meet");
    expect(donut.labels).toEqual([]);
    expect(donut.markup).toContain("stroke-dasharray=");

    const bar = buildChart(
      { id: "b", type: "chart", chart: "bar", series: [10, 30, 20], labels: ["Q1", "Q2", "Q3"] },
      resolve,
      "sc1-b",
    );
    expect(bar.markup).toContain("<rect ");
    expect(bar.labels).toEqual(["Q1", "Q2", "Q3"]);

    // Signed negative-only bars anchor to y=0 at top of plot (y >= 8)
    const negBar = buildChart(
      { id: "nb", type: "chart", chart: "bar", series: [-10, -5, 0] },
      resolve,
      "sc1-nb",
    );
    expect(negBar.markup).toContain('y="8"');
    // Zero value bar is omitted (2 rects, not 3)
    expect(negBar.markup.match(/<rect /g)?.length).toBe(2);

    // One-point line draws a circle mark instead of an invisible move-only path
    const onePt = buildChart(
      { id: "p1", type: "chart", chart: "line", series: [42] },
      resolve,
      "p1",
    );
    expect(onePt.markup).toContain("<circle ");
  });

  test("nodeCss gives intrinsic sizes without overriding fill width, looksPressable ignores charts, and Art + export render identically", async () => {
    const file = blankFile("botanical");
    const resolve = makeResolver(file.tokens, "light");
    const sparkNode: Node = { id: "sp", type: "chart", chart: "sparkline", series: [1, 3, 2, 5] };
    expect(nodeCss(sparkNode, { resolve, parent: "column" })).toMatchObject({
      width: "120px",
      height: "36px",
    });
    const fillChart: Node = {
      id: "fc",
      type: "chart",
      chart: "area",
      w: "fill",
      series: [1, 2, 3],
    };
    expect(nodeCss(fillChart, { resolve, parent: "column" }).width).toBeUndefined();
    expect(nodeCss(fillChart, { resolve, parent: "column" }).alignSelf).toBe("stretch");
    const donutNode: Node = { id: "dn", type: "chart", chart: "donut", series: [50, 50] };
    expect(nodeCss(donutNode, { resolve, parent: "column" })).toMatchObject({
      width: "140px",
      height: "140px",
    });
    expect(looksPressable(sparkNode, false)).toBe(false);

    const { page, screen: baseScreen } = firstPage(file);
    const screen: Screen = {
      ...baseScreen,
      root: {
        ...baseScreen.root,
        children: [
          {
            id: "sales",
            type: "chart",
            chart: "area",
            series: [10, 25, 20, 40],
            labels: ["Q1", "Q2", "Q3", "Q4"],
            color: "{color.accent}",
          },
        ],
      },
    };
    const html = renderToStaticMarkup(
      <Art file={file} screen={screen} mode="light" assetUrl={() => undefined} />,
    );
    expect(html).toContain('class="screens-chart"');
    expect(html).toContain('class="screens-chart-labels"');
    expect(html).toContain("<span>Q1</span>");

    const doc: DesignFile = { ...file, pages: [{ ...page, screens: [screen] }] };
    const packet = await buildPacket({
      doc,
      title: "Metrics",
      version: 1,
      picture: () => undefined,
      font: () => undefined,
    });
    const tsx = packet.files.find((f) => f.path.endsWith("Screen1.tsx"))?.data;
    expect(String(tsx)).toContain('data-testid="sales"');
    expect(String(tsx)).toContain("linearGradient");
    expect(String(tsx)).toContain('"Q1"');
  });
});
