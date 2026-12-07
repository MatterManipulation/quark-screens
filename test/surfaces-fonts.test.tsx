import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { packBundle } from "../src/archive/pack.js";
import { unpackArchive } from "../src/archive/unpack.js";
import { assetId, sniff } from "../src/assets.js";
import { buildPacket } from "../src/export/packet.js";
import { contrastIssues } from "../src/model/contrast.js";
import { blankFile } from "../src/model/starters.js";
import { nodeCss, paintCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { DesignFile, Node, Page, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { Art } from "../ui/art/Art.js";
import { formatGradient, parseGradient } from "../ui/editor/inspector/gradient.js";

const fontPath = (file: string) => resolve(process.cwd(), "assets/fonts", file);

function firstPage(file: DesignFile): { page: Page; screen: Screen } {
  const page = file.pages[0];
  const screen = page?.screens[0];
  if (!page || !screen) throw new Error("blankFile missing first screen");
  return { page, screen };
}

describe("surfaces, fonts, and hand-craft", () => {
  test("paintCss composes stacked fills and wraps non-final solid colours", () => {
    expect(paintCss("#112233")).toBe("#112233");
    expect(
      paintCss([
        "linear-gradient(180deg, rgba(255,255,255,0.2), rgba(255,255,255,0))",
        "rgba(0,0,0,0.4)",
        "#112233",
      ]),
    ).toBe(
      "linear-gradient(180deg, rgba(255,255,255,0.2), rgba(255,255,255,0)), linear-gradient(rgba(0,0,0,0.4), rgba(0,0,0,0.4)), #112233",
    );
  });

  test("nodeCss composes blur + saturate + bright and blend, and contrastIssues composites stacked fills", () => {
    const file = blankFile("neutral");
    const resolve = makeResolver(file.tokens, "light");
    const node: Node = {
      id: "glass",
      type: "frame",
      fill: ["rgba(255,255,255,0.5)", "{color.accent}"],
      blur: 20,
      saturate: 1.8,
      bright: 1.05,
      blend: "multiply",
      grain: 0.08,
      children: [],
    };
    const css = nodeCss(node, { resolve, parent: "column" });
    expect(css.backdropFilter).toBe("blur(20px) saturate(180%) brightness(105%)");
    expect(css.WebkitBackdropFilter).toBe("blur(20px) saturate(180%) brightness(105%)");
    expect(css.mixBlendMode).toBe("multiply");
    expect(String(css.background)).toContain("linear-gradient(rgba(255,255,255,0.5)");

    // Solid stack contrast compositing: 50% white over black = mid grey (~128), so white text fails AA
    const issues = contrastIssues(
      {
        id: "root",
        type: "frame",
        fill: ["rgba(255,255,255,0.5)", "#000000"],
        children: [{ id: "t", type: "text", text: "Hello", color: "#ffffff", size: 14 }],
      },
      file.tokens,
      "light",
    );
    expect(issues.length).toBe(1);
    const passing = contrastIssues(
      {
        id: "root",
        type: "frame",
        fill: ["rgba(0,0,0,0.4)", "#000000"],
        children: [{ id: "t", type: "text", text: "Hello", color: "#ffffff", size: 14 }],
      },
      file.tokens,
      "light",
    );
    expect(passing.length).toBe(0);
  });

  test("validation accepts stacked fills (up to 4) and rejects 5 fills", () => {
    const base = blankFile("neutral");
    const { page, screen } = firstPage(base);
    const ok: DesignFile = {
      ...base,
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                fill: [
                  "linear-gradient(135deg, {color.accent} 0%, rgba(0,0,0,0) 100%)",
                  "{color.surface}",
                ],
                grain: 0.06,
                blur: 16,
                saturate: 1.5,
                bright: 1.1,
                blend: "overlay",
                children: [
                  {
                    id: "hero",
                    type: "image",
                    w: "fill",
                    h: 200,
                    scrim: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.6) 100%)",
                    grain: 0.05,
                    prompt: "Morning sunlight through monstera leaves",
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const checked = checkFile(ok);
    expect(checked.ok).toBe(true);

    const tooMany: DesignFile = {
      ...ok,
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                fill: ["#111", "#222", "#333", "#444", "#555"],
              },
            },
          ],
        },
      ],
    };
    expect(checkFile(tooMany).ok).toBe(false);
  });

  test("sniff extracts metadata from real WOFF2 fonts and rejects fake wOF2 bytes", () => {
    const serifBytes = new Uint8Array(readFileSync(fontPath("instrument-serif.woff2")));
    const found = sniff(serifBytes);
    expect(found?.type).toBe("font/woff2");
    expect(found?.family).toBe("Instrument Serif");
    expect(found?.style).toBe("normal");
    expect(found?.w).toBe(0);
    expect(found?.h).toBe(0);

    const italicBytes = new Uint8Array(readFileSync(fontPath("dm-sans-italic.woff2")));
    const italic = sniff(italicBytes);
    expect(italic?.type).toBe("font/woff2");
    expect(italic?.family).toBe("DM Sans");
    expect(italic?.style).toBe("italic");
    expect(italic?.weight).toContain(" ");

    const spoof = new Uint8Array(64);
    spoof.set([0x77, 0x4f, 0x46, 0x32]); // "wOF2" with garbage payload
    expect(sniff(spoof)).toBeUndefined();
  });

  test("font/woff2 assets are rejected on image.src, screen.ref, and screen.refs, but round-trip in archives and export", async () => {
    const fontBytes = new Uint8Array(readFileSync(fontPath("outfit.woff2")));
    const id = assetId(fontBytes);
    const meta = sniff(fontBytes);
    if (!meta) throw new Error("expected valid woff2");
    const base = blankFile("neutral");
    const { page, screen } = firstPage(base);
    const fontAsset = {
      name: "outfit.woff2",
      type: "font/woff2" as const,
      w: 0,
      h: 0,
      bytes: fontBytes.length,
      family: meta.family,
      style: meta.style,
      weight: meta.weight,
    };
    const doc: DesignFile = {
      ...base,
      assets: { [id]: fontAsset },
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                children: [{ id: "h", type: "text", text: "Hello", family: meta.family }],
              },
            },
          ],
        },
      ],
    };
    expect(checkFile(doc).ok).toBe(true);

    // Reject font on image.src
    const badImage: DesignFile = {
      ...doc,
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                children: [{ id: "pic", type: "image", src: id }],
              },
            },
          ],
        },
      ],
    };
    expect(checkFile(badImage).ok).toBe(false);

    // Reject font on screen.ref and screen.refs
    const badRef: DesignFile = {
      ...doc,
      pages: [{ ...page, screens: [{ ...screen, ref: id }] }],
    };
    expect(checkFile(badRef).ok).toBe(false);

    const badRefs: DesignFile = {
      ...doc,
      pages: [{ ...page, screens: [{ ...screen, refs: { "default/light": id } }] }],
    };
    expect(checkFile(badRefs).ok).toBe(false);

    // Archive pack + unpack round-trip
    const packed = packBundle(
      {
        title: "Font test",
        rev: 1,
        touched: false,
        doc,
        assets: new Map([[id, { type: "font/woff2", bytes: fontBytes }]]),
        versions: [],
        notes: [],
      },
      "0.3.0",
      new Date(),
    );
    const unpacked = unpackArchive(packed.bytes);
    expect(unpacked.ok).toBe(true);
    if (unpacked.ok) {
      expect(unpacked.bundle.assets.get(id)?.type).toBe("font/woff2");
    }

    // Export packet includes custom font asset when family isn't bundled
    const customDoc: DesignFile = {
      ...doc,
      assets: { [id]: { ...fontAsset, family: "Brand Display" } },
      pages: [
        {
          ...page,
          screens: [
            {
              ...screen,
              root: {
                ...screen.root,
                grain: 0.05,
                children: [
                  { id: "h", type: "text", text: "Hello", family: "Brand Display" },
                  {
                    id: "hero",
                    type: "image",
                    w: "fill",
                    h: 160,
                    scrim: "linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,0.5))",
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const packet = await buildPacket({
      doc: customDoc,
      title: "Brand",
      version: 1,
      picture: (assetKey) => (assetKey === id ? fontBytes : undefined),
      font: () => undefined,
    });
    expect(packet.files.some((f) => f.path === `assets/fonts/${id}.woff2`)).toBe(true);
    const fontsCss = packet.files.find((f) => f.path === "app/src/styles/fonts.css")?.data;
    expect(String(fontsCss)).toContain('font-family:"Brand Display"');
    expect(packet.notCarried.some((line) => line.includes("Brand Display"))).toBe(false);
  });

  test("Art renders grain as child overlay, image scrim wrapper, and unfilled image brief", () => {
    const file = blankFile("neutral");
    const { screen: baseScreen } = firstPage(file);
    const screen: Screen = {
      ...baseScreen,
      root: {
        ...baseScreen.root,
        grain: 0.07,
        children: [
          {
            id: "hero",
            type: "image",
            w: "fill",
            h: 180,
            src: "p-pic",
            scrim: "linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,0.6))",
            grain: 0.04,
          },
          {
            id: "slot",
            type: "image",
            w: "fill",
            h: 120,
            prompt: "Minimal studio ceramic vase",
          },
        ],
      },
    };
    const html = renderToStaticMarkup(
      <Art
        file={file}
        screen={screen}
        mode="light"
        assetUrl={(id) => (id === "p-pic" ? "data:image/png;base64,abc" : undefined)}
      />,
    );
    expect(html.match(/class="screens-grain"/g)?.length).toBe(2);
    expect(html).toContain('class="screens-image-wrap"');
    expect(html).toContain('class="screens-scrim"');
    expect(html).toContain("Minimal studio ceramic vase");
  });

  test("gradient parser and formatter round-trip token stops and rgba stops", () => {
    const raw =
      "linear-gradient(135deg, {color.accent} 0%, rgba(16, 185, 129, 0.5) 50%, {color.surface} 100%)";
    const parsed = parseGradient(raw);
    expect(parsed).toEqual({
      kind: "linear",
      angle: 135,
      origin: "center",
      stops: [
        { color: "{color.accent}", at: 0 },
        { color: "rgba(16, 185, 129, 0.5)", at: 50 },
        { color: "{color.surface}", at: 100 },
      ],
    });
    if (!parsed) throw new Error("expected parsed gradient");
    expect(formatGradient(parsed)).toBe(raw);

    const radial = parseGradient("radial-gradient(circle at top left, #ff0000 10%, #0000ff 90%)");
    expect(radial?.kind).toBe("radial");
    expect(radial?.origin).toBe("top left");
    if (!radial) throw new Error("expected radial gradient");
    expect(formatGradient(radial)).toBe(
      "radial-gradient(circle at top left, #ff0000 10%, #0000ff 90%)",
    );

    // Preserves custom radial shape/size prefixes and refuses unparseable headers
    const sized = parseGradient("radial-gradient(120% 80% at 50% 0%, #fff, #000)");
    expect(sized?.radialShape).toBe("120% 80%");
    expect(sized?.origin).toBe("50% 0%");
    if (!sized) throw new Error("expected sized radial gradient");
    expect(formatGradient(sized)).toBe("radial-gradient(120% 80% at 50% 0%, #fff 0%, #000 100%)");
    const ellipse = parseGradient("radial-gradient(ellipse at center, #fff, #000)");
    expect(ellipse?.radialShape).toBe("ellipse");
    if (!ellipse) throw new Error("expected ellipse radial gradient");
    expect(formatGradient(ellipse)).toBe("radial-gradient(ellipse at center, #fff 0%, #000 100%)");
    expect(parseGradient("linear-gradient(0.5turn, #fff, #000)")).toBeUndefined();
    expect(parseGradient("radial-gradient(in oklch, #fff, #000)")).toBeUndefined();
  });
});
