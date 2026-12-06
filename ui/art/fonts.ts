// Screens draws designs with its own bundled fonts (OFL), so the editor, Try it,
// cards and the agent's pictures all show the same letters, whatever Matter's theme.
import fonts from "../../assets/fonts/fonts.json" with { type: "json" };

type Face = (typeof fonts)[number];

const url = (face: Face) => new URL(`./files/${face.file}`, import.meta.url).href;
let registered: Promise<void> | undefined;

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

/** @font-face rules with embedded data, for the families a picture uses. */
export async function embeddedFontCss(
  families: ReadonlySet<string>,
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
  return { css: rules.join("\n"), used: [...new Set(faces.map((face) => face.family))] };
}

export const fontFamilies = [...new Set(fonts.map((face) => face.family))];
