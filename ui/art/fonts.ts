// Screens draws designs with its own bundled fonts (OFL), so the editor, Try it,
// cards and the agent's pictures all show the same letters, whatever Matter's theme.
import fonts from "../../assets/fonts/fonts.json" with { type: "json" };
import {
  customFontFamily,
  fontFaceRule,
  isValidFontStyle,
  isValidFontWeight,
} from "../../src/model/font-meta.js";
import type { DesignFile } from "../../src/model/types.js";

export { customFontFamily };

type Face = (typeof fonts)[number];

/** With this code's own `?revision=`: Matter lets a browser keep such a file for good. */
const url = (face: Face) =>
  new URL(`./files/${face.file}${new URL(import.meta.url).search}`, import.meta.url).href;
let registered: Promise<void> | undefined;
const registeredCustom = new Map<string, Promise<void>>();

export function registerFonts(): Promise<void> {
  if (registered) return registered;
  // Outside a browser (tests) there is nothing to register.
  if (typeof FontFace === "undefined" || typeof document === "undefined") return Promise.resolve();
  registered = Promise.all(
    fonts.map(async (face) => {
      const font = new FontFace(face.family, `url("${url(face)}") format("woff2")`, {
        style: face.style,
        weight: `${face.weight[0]} ${face.weight[1]}`,
        display: "block",
      });
      document.fonts.add(font);
      await font.load().catch(() => undefined);
    }),
  ).then(() => undefined);
  return registered;
}

/** Register any project-uploaded WOFF2 fonts in `doc.assets` so live views and captures use them. */
export function registerDocFonts(
  doc: Pick<DesignFile, "assets"> | undefined,
  assetUrl: (id: string) => string | undefined,
): Promise<void> {
  if (typeof FontFace === "undefined" || typeof document === "undefined" || !doc?.assets)
    return Promise.resolve();
  const tasks: Promise<void>[] = [];
  for (const [id, asset] of Object.entries(doc.assets)) {
    if (asset.type !== "font/woff2") continue;
    const src = assetUrl(id);
    if (!src) continue;
    const family = customFontFamily(asset);
    const style = isValidFontStyle(asset.style) ? asset.style : "normal";
    const weight = isValidFontWeight(asset.weight) ? asset.weight.trim() : "400";
    const key = `${id}:${family}:${style}:${weight}`;
    let loading = registeredCustom.get(key);
    if (!loading) {
      loading = (async () => {
        const font = new FontFace(family, `url("${src}") format("woff2")`, {
          style,
          weight,
          display: "block",
        });
        document.fonts.add(font);
        await font.load().catch(() => undefined);
      })();
      registeredCustom.set(key, loading);
    }
    tasks.push(loading);
  }
  return Promise.all(tasks).then(() => undefined);
}

const dataUrls = new Map<string, Promise<string>>();

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("No data"));
    reader.onerror = () => reject(new Error("Couldn't read the font"));
    reader.readAsDataURL(blob);
  });
}

/** @font-face rules with embedded data, for the families a picture uses (bundled + custom). */
export async function embeddedFontCss(
  families: ReadonlySet<string>,
  doc?: DesignFile,
  assetUrl?: (id: string) => string | undefined,
): Promise<{ css: string; used: string[] }> {
  const faces = fonts.filter((face) => families.has(face.family));
  const rules = await Promise.all(
    faces.map(async (face) => {
      let data = dataUrls.get(face.file);
      if (!data) {
        data = fetch(url(face)).then((response) => {
          if (!response.ok) throw new Error("Font file missing");
          return response.blob().then(toDataUrl);
        });
        dataUrls.set(face.file, data);
      }
      return `@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight[0]} ${face.weight[1]};src:url("${await data}") format("woff2");}`;
    }),
  );
  const used = new Set(faces.map((face) => face.family));
  if (doc?.assets && assetUrl) {
    const custom = Object.entries(doc.assets).filter(([, asset]) => {
      if (asset.type !== "font/woff2") return false;
      return families.has(customFontFamily(asset));
    });
    const customRules = await Promise.all(
      custom.map(async ([id, asset]) => {
        const src = assetUrl(id);
        if (!src) return "";
        const family = customFontFamily(asset);
        const key = `asset:${id}`;
        let data = dataUrls.get(key);
        if (!data) {
          data = fetch(src).then((response) => {
            if (!response.ok) throw new Error("Custom font file missing");
            return response.blob().then(toDataUrl);
          });
          dataUrls.set(key, data);
        }
        try {
          const encoded = await data;
          used.add(family);
          return fontFaceRule({
            family,
            style: asset.style,
            weight: asset.weight,
            srcUrl: encoded,
          });
        } catch {
          return "";
        }
      }),
    );
    for (const rule of customRules) if (rule) rules.push(rule);
  }
  return { css: rules.join("\n"), used: [...used] };
}

export const fontFamilies = [...new Set(fonts.map((face) => face.family))];
