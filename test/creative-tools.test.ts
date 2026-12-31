import { describe, expect, it } from "vitest";
import { kitAnswer } from "../src/answers.js";
import { sniff } from "../src/assets.js";
import { printScreen } from "../src/export/screen-file.js";
import { expandTree } from "../src/model/components.js";
import { applyOps } from "../src/model/edit.js";
import { iconMarkup, isIcon, searchIcons } from "../src/model/icons.js";
import { specAnswer } from "../src/model/spec.js";
import { blankFile } from "../src/model/starters.js";
import { childAxis, dropShadowCss, nodeCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Components, DesignFile, Node, Screen } from "../src/model/types.js";
import { renderVectorSvg, validateVectorSvg, validateViewBox } from "../src/model/vector-safe.js";
import { assetCatalog, filterAssets } from "../ui/editor/assets/model.js";
import { assetExtensions } from "../ui/editor/inspector/references.js";

describe("icon component props", () => {
  it("expands, validates, routes set, and tracks spec origin for icon props", () => {
    const file = blankFile("matter");
    const created = applyOps(
      file,
      [
        {
          op: "component",
          id: "nav-item",
          name: "Nav item",
          root: {
            id: "root",
            type: "frame",
            dir: "row",
            gap: 8,
            children: [
              { id: "ic", type: "icon", icon: "settings", size: 16 },
              { id: "lbl", type: "text", text: "General" },
            ],
          },
          props: {
            icon: { kind: "icon", layer: "ic", default: "settings" },
            label: { kind: "text", layer: "lbl", default: "General" },
          },
        },
        {
          op: "layer",
          screen: "screen-1",
          node: {
            id: "item-1",
            type: "instance",
            of: "nav-item",
            props: { icon: "sparkles", label: "Agent" },
          },
        },
      ],
      { icon: isIcon },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const screen = created.file.pages[0]?.screens[0] as Screen;
    const expanded = expandTree(screen.root, created.file.components);
    const ic = expanded.children?.[0]?.children?.[0];
    expect(ic?.icon).toBe("sparkles");

    const spec = specAnswer(created.file, screen, { layer: "item-1/ic" }) as {
      values: Record<string, string>;
    };
    expect(spec.values.icon).toContain("prop icon");

    // Setting inner icon updates the bound prop instead of writing a raw override.
    const edited = applyOps(
      created.file,
      [{ op: "set", screen: "screen-1", layers: ["item-1/ic"], fields: { icon: "search" } }],
      { icon: isIcon },
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const inst = edited.file.pages[0]?.screens[0]?.root.children?.[0];
    expect(inst?.props?.icon).toBe("search");
    expect(inst?.over).toBeUndefined();

    // Rejects unknown icon names in instance props, icon layers and component defaults,
    // naming up to three nearest icons when any match.
    const badProp = applyOps(
      created.file,
      [
        {
          op: "layer",
          screen: "screen-1",
          node: {
            id: "item-bad",
            type: "instance",
            of: "nav-item",
            props: { icon: "circle-alert" },
          },
        },
      ],
      { icon: isIcon },
    );
    expect(badProp.ok).toBe(false);
    if (!badProp.ok)
      expect(badProp.problems[0]?.message).toBe(
        "props.icon: circle-alert isn't a known icon. Did you mean circle-exclamation-point?",
      );

    const badLayer = applyOps(
      created.file,
      [
        {
          op: "layer",
          screen: "screen-1",
          node: { id: "warn", type: "icon", icon: "circle-alert" },
        },
      ],
      { icon: isIcon },
    );
    expect(badLayer.ok).toBe(false);
    if (!badLayer.ok)
      expect(badLayer.problems[0]?.message).toBe(
        "icon: circle-alert isn't a known icon. Did you mean circle-exclamation-point?",
      );

    const threeNear = applyOps(
      created.file,
      [
        {
          op: "layer",
          screen: "screen-1",
          node: { id: "chk", type: "icon", icon: "check-circle" },
        },
      ],
      { icon: isIcon },
    );
    expect(threeNear.ok).toBe(false);
    if (!threeNear.ok) {
      const msg = threeNear.problems[0]?.message ?? "";
      expect(msg).toMatch(/^icon: check-circle isn't a known icon\. Did you mean /);
      const suggested = msg.slice(msg.indexOf("Did you mean ") + 13, -1).split(", ");
      expect(suggested.length).toBeLessThanOrEqual(3);
      expect(suggested).toContain("circle-check");
    }

    const noMatch = applyOps(
      created.file,
      [
        {
          op: "layer",
          screen: "screen-1",
          node: { id: "zzz", type: "icon", icon: "zzz-nope" },
        },
      ],
      { icon: isIcon },
    );
    expect(noMatch.ok).toBe(false);
    if (!noMatch.ok)
      expect(noMatch.problems[0]?.message).toBe(
        "icon: zzz-nope isn't a known icon. Search kit icons.",
      );
  });
});

describe("CSS Grid cols and minCol", () => {
  it("emits CSS Grid tracks and clean child sizing inside grid containers", () => {
    const file = blankFile("matter");
    const resolve = makeResolver(file.tokens, "dark");

    const gridNode: Node = { id: "shelf", type: "frame", cols: 3, gap: 16 };
    expect(childAxis(gridNode)).toBe("grid");
    const gridCss = nodeCss(gridNode, { resolve, parent: "column" });
    expect(gridCss.display).toBe("grid");
    expect(gridCss.gridTemplateColumns).toBe("repeat(3, minmax(0, 1fr))");
    expect(gridCss.gap).toBe("16px");
    expect(gridCss.flexDirection).toBeUndefined();

    const autoGrid = nodeCss(
      { id: "auto", type: "frame", minCol: 240, gap: 12 },
      { resolve, parent: "column" },
    );
    expect(autoGrid.display).toBe("grid");
    expect(autoGrid.gridTemplateColumns).toBe("repeat(auto-fill, minmax(240px, 1fr))");

    const cell = nodeCss(
      { id: "card", type: "frame", w: "fill", h: 180 },
      { resolve, parent: "grid" },
    );
    expect(cell.width).toBe("100%");
    expect(cell.height).toBe("180px");
    expect(cell.flexGrow).toBeUndefined();
    expect(cell.alignSelf).toBeUndefined();
  });
});

describe("safe inline vector layer", () => {
  it("accepts allowlisted SVG geometry with tokens and scopes local gradient IDs", () => {
    const svg =
      '<defs><linearGradient id="g1"><stop offset="0%" stop-color="{color.accent}" /><stop offset="100%" stop-color="#000" /></linearGradient></defs><path d="M0 40 C0 10 10 0 40 0" fill="none" stroke="url(#g1)" stroke-width="3" />';
    expect(validateVectorSvg(svg)).toBeUndefined();
    expect(validateViewBox("0 0 240 48")).toBeUndefined();

    const file = blankFile("matter");
    const resolve = makeResolver(file.tokens, "dark");
    const rendered = renderVectorSvg(svg, resolve, "hero:bracket");
    expect(rendered).toContain('id="v-hero_3a_bracket-g1"');
    expect(rendered).toContain('stroke="url(#v-hero_3a_bracket-g1)"');
    expect(rendered).toContain('stop-color="#7aa2f7"');

    // Spaced id/url forms are canonicalized, and separator-distinct scopes never collide.
    const spaced =
      '<defs><linearGradient id = "g1"><stop offset="0%" stop-color="#fff"/></linearGradient></defs><path d="M0 0" fill="url( #g1 )"/>';
    const a = renderVectorSvg(spaced, resolve, "card/icon");
    const b = renderVectorSvg(spaced, resolve, "cardicon");
    expect(a).toContain('id="v-card_2f_icon-g1"');
    expect(a).toContain('fill="url(#v-card_2f_icon-g1)"');
    expect(a).not.toBe(b);
  });

  it("rejects scripts, event handlers, NBSP bypasses, entities, CSS escapes, undeclared refs and malformed tags", () => {
    expect(validateVectorSvg("<script>alert(1)</script>")).toBeDefined();
    expect(validateVectorSvg('<path d="M0 0" onclick="alert(1)" />')).toBeDefined();
    // NBSP must not act as attribute whitespace (HTML parser differential guard).
    expect(validateVectorSvg('<path\u00a0d="M0 0" />')).toBeDefined();
    expect(validateVectorSvg('<path d=\u00a0"M0 0" />')).toBeDefined();
    // HTML entities and CSS escapes are disallowed in attribute values.
    expect(validateVectorSvg('<path d="M0 0" fill="&#x75;rl(#x)" />')).toBeDefined();
    expect(validateVectorSvg('<path d="M0 0" fill="\\75rl(#x)" />')).toBeDefined();
    // url(#id) must point to an ID declared inside the same vector.
    expect(validateVectorSvg('<path d="M0 0" fill="url(#missing)" />')).toBeDefined();
    expect(validateVectorSvg("<foreignObject><div /></foreignObject>")).toBeDefined();
    expect(validateVectorSvg('<image href="https://evil.test/x.png" />')).toBeDefined();
    expect(validateVectorSvg('<path d="M0 0" fill="url(https://evil.test/a#x)" />')).toBeDefined();
    expect(validateVectorSvg('<path d="M0 0" style="fill:red" />')).toBeDefined();
    expect(validateVectorSvg("<!-- comment --><path d='M0 0' />")).toBeDefined();
    expect(validateVectorSvg('<g><path d="M0 0" />')).toBeDefined();
    expect(validateVectorSvg('<path d="M0 0"')).toBeDefined();
    expect(validateViewBox("0 0 -10 20")).toBeDefined();

    // Fail-closed at render time too.
    const file = blankFile("matter");
    const resolve = makeResolver(file.tokens, "dark");
    expect(renderVectorSvg("<script>alert(1)</script>", resolve, "x")).toBe("");
  });

  it("validates vector token refs and exports vector + dropShadow cleanly to React/CSS", () => {
    const file = blankFile("matter");
    const edited = applyOps(file, [
      {
        op: "screen",
        id: "landing",
        name: "Landing",
        w: 1440,
        h: 5200,
        root: {
          id: "root",
          type: "frame",
          cols: 3,
          gap: 24,
          children: [
            {
              id: "bracket",
              type: "vector",
              w: 120,
              h: 40,
              viewBox: "0 0 120 40",
              svg: '<path d="M2 38 V16 Q2 2 16 2 H40" fill="none" stroke="{color.accent}" stroke-width="2" />',
              dropShadow: "0 12 20 rgba(0,0,0,0.45)",
            },
          ],
        },
      },
    ]);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;

    const screen = edited.file.pages[0]?.screens.find((s) => s.id === "landing") as Screen;
    const printed = printScreen(edited.file, screen, { component: "Landing", frame: "landing" });
    expect(printed.css).toContain("display: grid");
    expect(printed.css).toContain("repeat(3, minmax(0, 1fr))");
    expect(printed.css).toContain("filter: drop-shadow(0 12px 20px rgba(0,0,0,0.45))");
    expect(printed.tsx).toContain("<svg");
    expect(printed.tsx).toContain("var(--color-accent)");

    // Rejects unknown token inside vector svg.
    const badToken = applyOps(file, [
      {
        op: "layer",
        screen: "screen-1",
        node: {
          id: "bad-vec",
          type: "vector",
          viewBox: "0 0 24 24",
          svg: '<path d="M0 0" stroke="{color.nonexistent}" />',
        },
      },
    ]);
    expect(badToken.ok).toBe(false);
  });

  it("formats dropShadow CSS stripping 4th spread length and supports shadow tokens in export", () => {
    expect(dropShadowCss("0 18 24 rgba(0,0,0,0.45)")).toBe(
      "drop-shadow(0 18px 24px rgba(0,0,0,0.45))",
    );
    expect(dropShadowCss("0 2 8 0 rgba(0,0,0,0.22)")).toBe(
      "drop-shadow(0 2px 8px rgba(0,0,0,0.22))",
    );
    expect(dropShadowCss("inset 0 4 8 2 #0004, 0 16 32 -4 rgba(0,0,0,0.5)")).toBe(
      "drop-shadow(0 4px 8px #0004) drop-shadow(0 16px 32px rgba(0,0,0,0.5))",
    );

    const file = blankFile("matter");
    const withTok = applyOps(file, [
      {
        op: "layer",
        screen: "screen-1",
        node: {
          id: "cutout",
          type: "vector",
          w: 40,
          h: 40,
          label: "Mark",
          viewBox: "0 0 24 24",
          svg: '<circle cx="12" cy="12" r="8" stroke="{color.accent}" stroke-width="{space.1}" />',
          dropShadow: "{shadow.small}",
        },
      },
      { op: "link", from: { screen: "screen-1", layer: "cutout" }, to: null },
    ]);
    expect(withTok.ok).toBe(true);
    if (!withTok.ok) return;
    const screen = withTok.file.pages[0]?.screens[0] as Screen;
    const printed = printScreen(withTok.file, screen, { component: "Home", frame: "home" });
    expect(printed.css).toContain("filter: drop-shadow(0 2px 8px rgba(0,0,0,0.22))");
    // Pressable vector renders inside a focusable button without duplicating aria-label.
    expect(printed.tsx).toContain("<button");
    expect(printed.tsx.match(/aria-label=/g)).toHaveLength(1);
    expect(printed.tsx).toContain("aria-hidden={true}");
  });

  it("switches exported vector SVG markup by mode when numeric tokens vary by mode", () => {
    const file = blankFile("matter");
    const withModeDim = applyOps(file, [
      {
        op: "tokens",
        set: { "space.stroke": { type: "dimension", modes: { light: 2, dark: 4 } } },
      },
      {
        op: "layer",
        screen: "screen-1",
        node: {
          id: "mark",
          type: "vector",
          w: 24,
          h: 24,
          viewBox: "0 0 24 24",
          svg: '<path d="M2 12 H22" stroke="{color.accent}" stroke-width="{space.stroke}" />',
        },
      },
    ]);
    expect(withModeDim.ok).toBe(true);
    if (!withModeDim.ok) return;
    const screen = withModeDim.file.pages[0]?.screens[0] as Screen;
    const printed = printScreen(withModeDim.file, screen, { component: "Home", frame: "home" });
    expect(printed.tsx).toContain("[mode]");
    expect(printed.tsx).toContain('stroke-width=\\"2\\"');
    expect(printed.tsx).toContain('stroke-width=\\"4\\"');
  });

  it("rejects negative or zero minCol literals and tokens", () => {
    const file = blankFile("matter");
    const negLiteral = applyOps(file, [
      { op: "layer", screen: "screen-1", node: { id: "g", type: "frame", minCol: -10 } },
    ]);
    expect(negLiteral.ok).toBe(false);

    const negTok = applyOps(file, [
      {
        op: "tokens",
        set: { "space.neg": { type: "dimension", modes: { light: 240, dark: -5 } } },
      },
      { op: "layer", screen: "screen-1", node: { id: "g", type: "frame", minCol: "{space.neg}" } },
    ]);
    expect(negTok.ok).toBe(false);
  });

  it("supports icon prop inside component expansion when using default", () => {
    const components: Components = {
      chip: {
        name: "Chip",
        props: { icon: { kind: "icon", layer: "ic", default: "star" } },
        root: {
          id: "root",
          type: "frame",
          children: [{ id: "ic", type: "icon", icon: "star", size: 14 }],
        },
      },
    };
    const expanded = expandTree(
      { id: "root", type: "frame", children: [{ id: "c1", type: "instance", of: "chip" }] },
      components,
    );
    expect(expanded.children?.[0]?.children?.[0]?.icon).toBe("star");
  });

  it("sanitizes project SVG assets idempotently and sniffs GIF assets", () => {
    const rawSvg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#9bd35a" /></svg>',
    );
    const found = sniff(rawSvg);
    expect(found?.type).toBe("image/svg+xml");
    expect(found?.w).toBe(48);
    expect(found?.h).toBe(48);
    expect(found?.clean).toBeDefined();
    const again = found?.clean && sniff(found.clean);
    expect(again?.type).toBe("image/svg+xml");
    expect(again?.clean).toEqual(found?.clean);

    // Quoted local gradient refs normalize cleanly to url(#g) so archive round-trips stay idempotent.
    const quotedGrad = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0%" stop-color="#fff"/></linearGradient></defs><rect width="24" height="24" fill="url(\'#g\')"/></svg>',
    );
    const qFound = sniff(quotedGrad);
    expect(qFound?.type).toBe("image/svg+xml");
    expect(qFound?.clean && new TextDecoder().decode(qFound.clean)).toContain('fill="url(#g)"');
    expect(qFound?.clean && sniff(qFound.clean)?.clean).toEqual(qFound?.clean);

    // Unsafe SVG uploads (including XML control chars) are refused.
    expect(
      sniff(
        new TextEncoder().encode(
          '<svg viewBox="0 0 24 24"><path d="M0 0" fill="\u0001#fff"/></svg>',
        ),
      ),
    ).toBeUndefined();
    expect(
      sniff(new TextEncoder().encode('<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>')),
    ).toBeUndefined();
    expect(
      sniff(
        new TextEncoder().encode(
          '<svg viewBox="0 0 24 24" onload="alert(1)"><path d="M0 0"/></svg>',
        ),
      ),
    ).toBeUndefined();
    expect(
      sniff(
        new TextEncoder().encode(
          '<svg viewBox="0 0 24 24"><foreignObject><div/></foreignObject></svg>',
        ),
      ),
    ).toBeUndefined();
    expect(
      sniff(
        new TextEncoder().encode(
          '<svg viewBox="0 0 24 24"><path d="M0 0" fill="url(#missing)"/></svg>',
        ),
      ),
    ).toBeUndefined();

    // Animated GIF header (GIF89a, 320×240 LE).
    const gifHeader = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00]);
    expect(sniff(gifHeader)).toEqual({ type: "image/gif", w: 320, h: 240 });
  });

  it("supports lean CSS motion field across icons, fields, and dots in export", () => {
    const file = blankFile("matter");
    const edited = applyOps(file, [
      {
        op: "layer",
        screen: "screen-1",
        node: { id: "orb", type: "icon", icon: "sparkles", size: 24, motion: "spin" },
      },
      {
        op: "layer",
        screen: "screen-1",
        node: { id: "inp", type: "field", placeholder: "Type", motion: "pulse" },
      },
      {
        op: "layer",
        screen: "screen-1",
        node: { id: "busy", type: "dots", motion: "float" },
      },
    ]);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const screen = edited.file.pages[0]?.screens[0] as Screen;
    const printed = printScreen(edited.file, screen, { component: "Home", frame: "home" });
    expect(printed.tsx).toContain('data-motion={"spin"}');
    expect(printed.tsx).toContain('data-motion={"pulse"}');
    expect(printed.tsx).toContain('data-motion={"float"}');
  });

  it("includes all 18 Matter-own glyphs in the icon catalog and exposes SVG/GIF extensions for upload", () => {
    const matterGlyphs = [
      "matter:mark",
      "matter:logo",
      "matter:quarks",
      "matter:gluon",
      "matter:agent",
      "matter:away",
      "matter:waiting",
      "matter:current",
      "matter:theme",
      "matter:linux",
      "matter:mini-pc",
      "matter:workstation",
      "matter:help",
      "matter:question",
      "matter:link",
      "matter:devices",
      "matter:fast",
      "matter:stop",
    ];
    for (const name of matterGlyphs) {
      expect(isIcon(name)).toBe(true);
      expect(iconMarkup(name, "t1")).toBeTruthy();
    }
    const found = searchIcons("matter", 24);
    for (const name of matterGlyphs) expect(found).toContain(name);
    expect(assetExtensions).toContain("svg");
    expect(assetExtensions).toContain("gif");

    // Progressive discovery: kit ops and fields filter cleanly by query.
    const opsFiltered = kitAnswer("ops", "asset, link") as { ops: Record<string, string> };
    expect(Object.keys(opsFiltered.ops)).toEqual([
      "link",
      "unlink",
      "link_library",
      "unlink_library",
      "asset",
    ]);
    type Guide = {
      types: Record<string, string>;
      fields: Record<string, string>;
      notes?: readonly string[];
    };
    const vector = kitAnswer("fields", "vector") as Guide;
    expect(Object.keys(vector.types)).toEqual(["vector"]);
    expect(Object.keys(vector.fields).join(", ").split(", ")).toContain("svg");
    // Every field of the whole guide is explained once; notes come unasked only.
    const whole = kitAnswer("fields") as Guide;
    const named = Object.keys(whole.fields).join(", ").split(", ");
    expect(new Set(named).size).toBe(named.length);
    const { instance, ...own } = whole.types;
    expect(instance).toMatch(/kit components/);
    for (const list of Object.values(own))
      for (const name of list.split(", ").filter(Boolean)) expect(named).toContain(name);
    expect(whole.notes).toBeTruthy();
    expect((kitAnswer("fields", "radius") as Guide).notes).toBeUndefined();
    // A short word finds the field called that, not every meaning that holds it.
    expect(Object.keys((kitAnswer("fields", "w") as Guide).fields)).toEqual(["w"]);
    // A query that matches nothing says so, with the types' names only.
    const nothing = kitAnswer("fields", "zzqx") as Record<string, unknown>;
    expect(Object.keys(nothing).sort()).toEqual(["none", "types"]);
    expect(nothing.none).toMatch(/^No field matches "zzqx"/);
  });

  it("catalogs project assets with layer uses, reference pins, and SVG/GIF kind labels", () => {
    const file = blankFile("matter");
    const edited = applyOps(file, [
      {
        op: "asset",
        id: "logo",
        name: "logo.svg",
        type: "image/svg+xml",
        w: 24,
        h: 24,
        bytes: 120,
      },
      {
        op: "asset",
        id: "ref-shot",
        name: "desk.png",
        type: "image/png",
        w: 1440,
        h: 900,
        bytes: 4096,
      },
      {
        op: "layer",
        screen: "screen-1",
        node: { id: "mark", type: "image", src: "logo", w: 24, h: 24 },
      },
      { op: "screen", id: "screen-1", refs: { "default/dark": "ref-shot" } },
    ]);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const catalog = assetCatalog(edited.file);
    expect(catalog.map((e) => [e.id, e.kind, e.uses, e.refs])).toEqual([
      ["logo", "SVG", 1, 0],
      ["ref-shot", "PNG", 0, 1],
    ]);
    expect(filterAssets(catalog, "svg").map((e) => e.id)).toEqual(["logo"]);

    // State deltas with per-mode src, breakpoint at.src, and instance over.src match findUses.
    const firstPage = file.pages[0];
    const base = firstPage?.screens[0];
    if (!firstPage || !base) return;
    const assets = Object.fromEntries(
      ["day", "night", "wide", "detail"].map((id) => [
        id,
        { name: `${id}.png`, type: "image/png" as const, w: 40, h: 40, bytes: 120 },
      ]),
    );
    const withDeltas: DesignFile = {
      ...file,
      assets,
      breakpoints: { desk: 1000 },
      components: {
        card: {
          name: "Card",
          root: {
            id: "card-root",
            type: "frame" as const,
            children: [{ id: "pic", type: "image" as const, w: 40, h: 40 }],
          },
        },
      },
      pages: [
        {
          ...firstPage,
          screens: [
            {
              ...base,
              root: {
                ...base.root,
                children: [
                  { id: "hero", type: "image" as const, src: "day", w: 40, h: 40 },
                  { id: "card", type: "instance" as const, of: "card" },
                ],
              },
              states: [
                {
                  id: "detail",
                  name: "Detail",
                  delta: {
                    edit: [
                      {
                        id: "hero",
                        delta: {
                          set: {
                            src: { light: "day", dark: "night" },
                            at: { desk: { src: "wide" } },
                          },
                        },
                      },
                      { id: "card", delta: { set: { over: { pic: { src: "detail" } } } } },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    expect(assetCatalog(withDeltas).map((e) => [e.id, e.uses])).toEqual([
      ["day", 1],
      ["detail", 1],
      ["night", 1],
      ["wide", 1],
    ]);
  });
});
