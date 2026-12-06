// Android and iOS token files through Style Dictionary (Apache-2.0): colours per mode
// (values/ and values-night/, an asset-catalog colour set with a dark appearance), sizes,
// and a type style per typography token. Values are resolved per mode before they go in.
import StyleDictionary from "style-dictionary";
import type { FormatFnArguments, TransformedToken } from "style-dictionary/types";
import { parseColour } from "../model/colour.js";
import { tokenPath, tokenValue } from "../model/tokens.js";
import type { Tokens, Typography } from "../model/types.js";

type Flat = { $type: string; $value: unknown };
type Group = { [key: string]: Group | Flat };

export type NativeFiles = {
  readonly files: Readonly<Record<string, string>>;
  readonly skipped: readonly string[];
};

const read = (tokens: Tokens, value: unknown, mode: string): unknown => {
  const path = tokenPath(value);
  return path === undefined ? value : tokenValue(tokens, path, mode);
};

/** One mode's tokens, resolved, with only what native platforms can carry. */
function nativeSet(tokens: Tokens, mode: string, skip: (why: string) => void): Group {
  const out: Group = {};
  for (const [name, token] of Object.entries(tokens.set)) {
    const value = tokenValue(tokens, name, mode);
    let flat: Flat | undefined;
    if (token.type === "color" && typeof value === "string" && parseColour(value))
      flat = { $type: "color", $value: value };
    else if (
      (token.type === "dimension" || token.type === "number" || token.type === "fontWeight") &&
      typeof value === "number"
    )
      flat = { $type: token.type, $value: value };
    else if (token.type === "typography" && typeof value === "object") {
      const type = value as Typography;
      const size = read(tokens, type.size, mode);
      const leading = read(tokens, type.leading, mode);
      if (typeof size === "number")
        flat = {
          $type: "typography",
          $value: {
            family: String(read(tokens, type.family, mode) ?? ""),
            size,
            weight: Number(read(tokens, type.weight, mode) ?? 400),
            // Screens' leading is a multiple under 5, else px; native wants a height.
            lineHeight:
              typeof leading === "number" ? (leading < 5 ? leading * size : leading) : undefined,
            tracking: Number(read(tokens, type.tracking, mode) ?? 0),
          },
        };
    }
    if (!flat) {
      if (token.type !== "fontFamily") skip(`${name} (${token.type})`);
      continue;
    }
    const path = name.split(".");
    let group = out;
    for (const key of path.slice(0, -1)) {
      const next = group[key];
      if (next && "$value" in next) break;
      group[key] = next ?? {};
      group = group[key] as Group;
    }
    group[path.at(-1) ?? name] = flat;
  }
  return out;
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");
const pascal = (word: string) =>
  word.replace(/(^|[^A-Za-z0-9])([A-Za-z0-9])/g, (_, __, ch: string) => ch.toUpperCase());
const round = (n: number) => Math.round(n * 100) / 100;

const typeOf = (token: TransformedToken) => token.$type ?? token.type;
const tokenOwnValue = (token: TransformedToken) => token.$value ?? token.value;
const typed = (dictionary: FormatFnArguments["dictionary"], type: string) =>
  dictionary.allTokens.filter((token) => typeOf(token) === type);

const header = "Printed by Screens with Style Dictionary. Printing the packet again replaces it.";

const formats = {
  "screens/android-type": ({ dictionary }: FormatFnArguments) => {
    const styles = typed(dictionary, "typography").map((token) => {
      const type = tokenOwnValue(token) as {
        family: string;
        size: number;
        weight: number;
        lineHeight?: number;
        tracking: number;
      };
      const font = type.family.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      const items = [
        `<item name="android:fontFamily">@font/${font}</item>`,
        `<item name="android:textSize">${round(type.size)}sp</item>`,
        `<item name="android:textFontWeight">${type.weight}</item>`,
        ...(type.lineHeight !== undefined
          ? [`<item name="android:lineHeight">${round(type.lineHeight)}sp</item>`]
          : []),
        ...(type.tracking ? [`<item name="android:letterSpacing">${type.tracking}</item>`] : []),
      ];
      return `  <style name="TextAppearance.${token.path.map(pascal).join(".")}">\n${items.map((item) => `    ${item}`).join("\n")}\n  </style>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${header} -->\n<resources>\n${styles.join("\n")}\n</resources>\n`;
  },
  "screens/ios-swift": ({ dictionary }: FormatFnArguments) => {
    const lines = dictionary.allTokens.flatMap((token) => {
      const value = tokenOwnValue(token) as never;
      switch (typeOf(token)) {
        case "color":
          return [`    public static let ${token.name} = Color("${token.name}")`];
        case "dimension":
          return [`    public static let ${token.name}: CGFloat = ${value}`];
        case "number":
        case "fontWeight":
          return [`    public static let ${token.name}: Double = ${value}`];
        case "typography": {
          const type = value as {
            family: string;
            size: number;
            weight: number;
            lineHeight?: number;
            tracking: number;
          };
          return [
            `    public static let ${token.name} = TextStyle(family: ${JSON.stringify(type.family)}, size: ${round(type.size)}, weight: ${type.weight}, lineHeight: ${round(type.lineHeight ?? type.size * 1.2)}, tracking: ${type.tracking})`,
          ];
        }
        default:
          return [];
      }
    });
    return [
      `// ${header}`,
      "// Colours come from Colors.xcassets, each with a light and a dark appearance.",
      "import SwiftUI",
      "",
      "public struct TextStyle {",
      "    public let family: String",
      "    public let size: CGFloat",
      "    public let weight: Int",
      "    /** Line height in points. */",
      "    public let lineHeight: CGFloat",
      "    /** Letter spacing in em. */",
      "    public let tracking: CGFloat",
      "}",
      "",
      "public enum Tokens {",
      ...lines,
      "}",
      "",
    ].join("\n");
  },
  "screens/ios-colors": ({ dictionary }: FormatFnArguments) =>
    JSON.stringify(
      Object.fromEntries(
        typed(dictionary, "color").map((token) => {
          const [r, g, b, a] = parseColour(String(tokenOwnValue(token))) ?? [0, 0, 0, 1];
          return [
            token.name,
            {
              red: `0x${hex2(r).toUpperCase()}`,
              green: `0x${hex2(g).toUpperCase()}`,
              blue: `0x${hex2(b).toUpperCase()}`,
              alpha: round(a).toFixed(3),
            },
          ];
        }),
      ),
    ),
};

const transforms = {
  "screens/android-color": {
    type: "value" as const,
    filter: (token: TransformedToken) => typeOf(token) === "color",
    transform: (token: TransformedToken) => {
      const [r, g, b, a] = parseColour(String(tokenOwnValue(token))) ?? [0, 0, 0, 1];
      return `#${hex2(a * 255)}${hex2(r)}${hex2(g)}${hex2(b)}`;
    },
  },
  "screens/dp": {
    type: "value" as const,
    filter: (token: TransformedToken) => typeOf(token) === "dimension",
    transform: (token: TransformedToken) => `${round(Number(tokenOwnValue(token)))}dp`,
  },
};

async function platformFiles(tokens: Group): Promise<Record<string, string>> {
  const dictionary = new StyleDictionary({
    tokens,
    usesDtcg: true,
    log: { verbosity: "silent", warnings: "disabled" },
    hooks: { formats, transforms },
    platforms: {
      android: {
        transforms: ["name/snake", "screens/android-color", "screens/dp"],
        files: [
          { destination: "colors.xml", format: "android/colors" },
          { destination: "dimens.xml", format: "android/dimens" },
          { destination: "type.xml", format: "screens/android-type" },
        ],
      },
      ios: {
        transforms: ["name/camel"],
        files: [
          { destination: "Tokens.swift", format: "screens/ios-swift" },
          { destination: "colors.json", format: "screens/ios-colors" },
        ],
      },
    },
  });
  const out: Record<string, string> = {};
  for (const platform of ["android", "ios"])
    for (const { destination, output } of await dictionary.formatPlatform(platform))
      if (destination && typeof output === "string") out[`${platform}/${destination}`] = output;
  return out;
}

function colourSets(light: string, dark: string | undefined): Record<string, string> {
  const day = JSON.parse(light) as Record<string, Record<string, string>>;
  const night = dark ? (JSON.parse(dark) as Record<string, Record<string, string>>) : {};
  const files: Record<string, string> = {
    "ios/Colors.xcassets/Contents.json": `${JSON.stringify({ info: { author: "xcode", version: 1 } }, null, 2)}\n`,
  };
  for (const [name, components] of Object.entries(day)) {
    const colour = (value: Record<string, string>) => ({
      "color-space": "srgb",
      components: value,
    });
    const colors = [
      { idiom: "universal", color: colour(components) },
      ...(night[name]
        ? [
            {
              idiom: "universal",
              appearances: [{ appearance: "luminosity", value: "dark" }],
              color: colour(night[name]),
            },
          ]
        : []),
    ];
    files[`ios/Colors.xcassets/${name}.colorset/Contents.json`] =
      `${JSON.stringify({ colors, info: { author: "xcode", version: 1 } }, null, 2)}\n`;
  }
  return files;
}

/** Android and iOS files under tokens/, and what they couldn't carry. */
export async function nativeTokens(tokens: Tokens): Promise<NativeFiles> {
  const skipped = new Set<string>();
  const first = tokens.modes[0] ?? "light";
  const night = tokens.modes.find((mode, index) => index > 0 && mode === "dark");
  for (const mode of tokens.modes)
    if (mode !== first && mode !== night)
      skipped.add(`mode ${mode} (only the first mode and dark)`);
  const day = await platformFiles(nativeSet(tokens, first, (why) => skipped.add(why)));
  const dark = night ? await platformFiles(nativeSet(tokens, night, () => undefined)) : undefined;
  const files: Record<string, string> = {
    "android/values/colors.xml": day["android/colors.xml"] ?? "",
    "android/values/dimens.xml": day["android/dimens.xml"] ?? "",
    "android/values/type.xml": day["android/type.xml"] ?? "",
    ...(dark && { "android/values-night/colors.xml": dark["android/colors.xml"] ?? "" }),
    "ios/Tokens.swift": day["ios/Tokens.swift"] ?? "",
    ...colourSets(day["ios/colors.json"] ?? "{}", dark?.["ios/colors.json"]),
  };
  return { files, skipped: [...skipped] };
}
