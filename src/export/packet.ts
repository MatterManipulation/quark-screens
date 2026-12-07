// The code packet: every file it holds, by path inside the packet folder. Pure but for the two
// readers it is given (pictures and fonts), so it is tested without Matter.
import fonts from "../../assets/fonts/fonts.json" with { type: "json" };
import { allScreens } from "../model/edit.js";
import { assetExtensions } from "../model/files.js";
import { customFontFamily, fontFaceRule } from "../model/font-meta.js";
import { iconMarkup } from "../model/icons.js";
import { withLibraries } from "../model/library-view.js";
import type { DesignFile } from "../model/types.js";
import {
  motionCanvasTsx,
  motionFiles,
  motionKitTs,
  motionModule,
  motionsDrawn,
} from "./app-motion.js";
import { baseCss, runtimeTs, uiTsx } from "./app-runtime.js";
import {
  appPackageJson,
  appTsx,
  indexHtml,
  mainTsx,
  playwrightConfig,
  testsPackageJson,
  tsconfigJson,
  viteConfig,
} from "./app-shell.js";
import { flowSteps, flowTs } from "./flow.js";
import { journeyTests } from "./journeys.js";
import { componentName, literal, slug, uniqueNames } from "./names.js";
import { readme } from "./readme.js";
import { printScreen } from "./screen-file.js";
import { specJson } from "./spec.js";
import { dtcgTokens, tokensCss } from "./tokens-dtcg.js";
import { nativeTokens } from "./tokens-native.js";

export type PacketFile = { readonly path: string; readonly data: string | Uint8Array };

export type PacketInput = {
  readonly doc: DesignFile;
  readonly title: string;
  readonly version: number;
  /** A picture's bytes by asset ID and extension; undefined when it is gone. */
  readonly picture: (id: string, extension: string) => Uint8Array | undefined;
  /** A bundled font or licence file's bytes by its file name. */
  readonly font: (name: string) => Uint8Array | undefined;
};

export type Packet = {
  readonly files: readonly PacketFile[];
  readonly screens: number;
  readonly notCarried: readonly string[];
};

const licenceOf = (family: string) => `${slug(family.toLowerCase())}-OFL.txt`;

function fontFiles(
  doc: DesignFile,
  families: ReadonlySet<string>,
  read: PacketInput["font"],
  readPicture: PacketInput["picture"],
  missing: string[],
) {
  const faces = fonts.filter((face) => families.has(face.family));
  const files: PacketFile[] = [];
  const rules: string[] = [];
  for (const face of faces) {
    const data = read(face.file);
    if (!data) {
      missing.push(`${face.family} ${face.style}`);
      continue;
    }
    files.push({ path: `assets/fonts/${face.file}`, data });
    rules.push(
      `@font-face {\n  font-family: "${face.family}";\n  font-style: ${face.style};\n  font-weight: ${face.weight[0]} ${face.weight[1]};\n  font-display: swap;\n  src: url("../../../assets/fonts/${face.file}") format("woff2");\n}`,
    );
  }
  for (const family of new Set(faces.map((face) => face.family))) {
    const licence = read(licenceOf(family));
    if (licence) files.push({ path: `assets/fonts/${licenceOf(family)}`, data: licence });
  }
  const bundled = new Set(faces.map((face) => face.family));
  for (const [id, asset] of Object.entries(doc.assets ?? {})) {
    if (asset.type !== "font/woff2") continue;
    const family = customFontFamily(asset);
    if (!families.has(family)) continue;
    const data = readPicture(id, "woff2");
    if (!data) {
      missing.push(`${family} (${asset.name})`);
      continue;
    }
    const file = `${id}.woff2`;
    files.push({ path: `assets/fonts/${file}`, data });
    rules.push(
      fontFaceRule({
        family,
        style: asset.style,
        weight: asset.weight,
        srcUrl: `../../../assets/fonts/${file}`,
        display: "swap",
      }),
    );
    bundled.add(family);
  }
  const system = [...families].filter((family) => !bundled.has(family));
  return { files, css: `${rules.join("\n\n")}\n`, bundled: [...bundled], system };
}

export async function buildPacket(input: PacketInput): Promise<Packet> {
  const { title, version } = input;
  // The app is built from what the file draws: linked libraries' tokens and components in.
  const doc = withLibraries(input.doc);
  const notCarried: string[] = [];
  const screens = allScreens(doc);
  const component = uniqueNames();
  const frame = uniqueNames();
  const names = new Map(
    screens.map((screen) => [
      screen.id,
      {
        component: component(componentName(screen.name, screen.id)),
        frame: frame(`sc-${slug(screen.id)}`),
      },
    ]),
  );
  // Motions the screens draw (linked libraries' too), each a module of its own.
  const motions = motionFiles(motionsDrawn(doc, screens));
  const printed = screens.map((screen) =>
    printScreen(doc, screen, names.get(screen.id) ?? { component: "Screen", frame: "sc" }, motions),
  );
  const motionPacket: PacketFile[] = motions.size
    ? [
        { path: "app/src/MotionCanvas.tsx", data: motionCanvasTsx },
        { path: "app/src/motions/kit.ts", data: motionKitTs },
        ...[...motions].map(([id, found]) => ({
          path: `app/src/motions/${found.file}.ts`,
          data: motionModule(doc.motions?.[id]?.code ?? ""),
        })),
      ]
    : [];
  const components = new Map(screens.map((screen, i) => [screen.id, printed[i]?.component ?? ""]));
  const steps = flowSteps(doc);

  const families = new Set(printed.flatMap((item) => [...item.families]));
  const missingFonts: string[] = [];
  const font = fontFiles(doc, families, input.font, input.picture, missingFonts);
  if (font.system.length)
    notCarried.push(`Fonts Screens doesn't bundle, left to the system: ${font.system.join(", ")}.`);
  if (missingFonts.length)
    notCarried.push(`Font files that couldn't be read: ${missingFonts.join(", ")}.`);

  const icons = new Set(printed.flatMap((item) => [...item.icons]));
  const iconsTs = [
    "// The icons the screens use: Lucide (ISC) and Matter's own glyphs.",
    "export const icons: Readonly<Record<string, string>> = {",
    ...[...icons]
      .sort()
      .map((name) => `  ${literal(name)}: ${literal(iconMarkup(name, "app") ?? "")},`),
    "};",
    "",
  ].join("\n");

  const pictureFiles: PacketFile[] = [];
  const pictureImports: string[] = [];
  const pictureEntries: string[] = [];
  for (const id of new Set(printed.flatMap((item) => [...item.pictures]))) {
    const asset = doc.assets?.[id];
    if (!asset) continue;
    const extension = assetExtensions[asset.type];
    const data = input.picture(id, extension);
    if (!data) {
      notCarried.push(`Picture ${asset.name}: its file is gone, so it draws as an empty box.`);
      continue;
    }
    const name = `picture${pictureImports.length}`;
    pictureFiles.push({ path: `assets/pictures/${id}.${extension}`, data });
    pictureImports.push(`import ${name} from "../../assets/pictures/${id}.${extension}";`);
    pictureEntries.push(`  ${literal(id)}: ${name},`);
  }
  const picturesTs = [
    "// The pictures by asset ID: files in assets/pictures, named by their content.",
    ...pictureImports,
    "",
    "export const pictures: Readonly<Record<string, string>> = {",
    ...pictureEntries,
    "};",
    "",
  ].join("\n");

  const native = await nativeTokens(doc.tokens);
  const dtcg = doc.tokens.modes.map((mode) => ({ mode, set: dtcgTokens(doc.tokens, mode) }));
  if (native.skipped.length)
    notCarried.push(
      `Android and iOS have no place for ${native.skipped.join(", ")}; the CSS and the DTCG files keep them.`,
    );
  const dtcgSkipped = [...new Set(dtcg.flatMap((item) => item.set.skipped))];
  if (dtcgSkipped.length)
    notCarried.push(`Tokens the DTCG files can't hold as they are: ${dtcgSkipped.join(", ")}.`);
  if (doc.breakpoints && Object.keys(doc.breakpoints).length)
    notCarried.push(
      "Breakpoint changes: each screen is printed at its own width; spec.json keeps each layer's changes by breakpoint.",
    );

  const over = screens.filter(
    (screen) => screen.under || screen.states?.some((state) => state.under),
  );
  if (over.length)
    notCarried.push(
      `Screens drawn over another (${over.map((screen) => screen.name).join(", ")}): the app shows each alone; spec.json names what lies beneath (\`under\`) and the design/ pictures show it.`,
    );

  const pictured = designCases(doc).length;
  const drawable = designCases(doc, Number.POSITIVE_INFINITY).length;
  if (drawable > pictured)
    notCarried.push(
      `Pictures in design/: ${pictured} of ${drawable} (every screen's Default first, then states); export a still for the rest.`,
    );

  const tests = journeyTests(doc);
  const files: PacketFile[] = [
    { path: "app/package.json", data: appPackageJson(title) },
    { path: "app/index.html", data: indexHtml(title) },
    { path: "app/tsconfig.json", data: tsconfigJson },
    { path: "app/vite.config.ts", data: viteConfig },
    { path: "app/src/main.tsx", data: mainTsx },
    { path: "app/src/App.tsx", data: appTsx },
    { path: "app/src/runtime.ts", data: runtimeTs },
    { path: "app/src/ui.tsx", data: uiTsx },
    { path: "app/src/flow.ts", data: flowTs(doc, steps, components) },
    { path: "app/src/icons.ts", data: iconsTs },
    { path: "app/src/pictures.ts", data: picturesTs },
    ...motionPacket,
    { path: "app/src/fixtures.json", data: `${JSON.stringify(doc.data ?? {}, null, 2)}\n` },
    { path: "app/src/styles/base.css", data: baseCss },
    { path: "app/src/styles/fonts.css", data: font.css },
    ...printed.flatMap((item) => [
      { path: `app/src/screens/${item.component}.tsx`, data: item.tsx },
      { path: `app/src/screens/${item.component}.css`, data: item.css },
    ]),
    { path: "tokens/css/tokens.css", data: tokensCss(doc.tokens) },
    ...dtcg.map(({ mode, set }) => ({
      path: `tokens/${slug(mode)}.tokens.json`,
      data: `${JSON.stringify(set.json, null, 2)}\n`,
    })),
    ...Object.entries(native.files).map(([path, data]) => ({ path: `tokens/${path}`, data })),
    ...pictureFiles,
    ...font.files,
    ...tests.map((test) => ({ path: test.path, data: test.text })),
    ...(tests.length
      ? [
          { path: "playwright.config.ts", data: playwrightConfig },
          { path: "package.json", data: testsPackageJson(title) },
        ]
      : []),
    { path: "spec.json", data: specJson(doc, { title, version, steps }) },
  ];
  const text = readme(doc, {
    title,
    version,
    components,
    steps,
    notCarried,
    fonts: font.bundled,
    pictures: pictureFiles.length,
  });
  return {
    files: [{ path: "README.md", data: text }, ...files],
    screens: screens.length,
    notCarried,
  };
}

/** The packet's size in bytes, for the confirmation. */
export const packetBytes = (packet: Packet): number =>
  packet.files.reduce(
    (sum, file) =>
      sum + (typeof file.data === "string" ? Buffer.byteLength(file.data) : file.data.byteLength),
    0,
  );

/** At most this many pictures of the design go in a packet: every state while it fits. */
const designCap = 60;

/** The cases a packet pictures: each screen's Default in every mode (its own, when fixed to
 * one), then its states while they fit under the cap. */
export function designCases(
  doc: DesignFile,
  cap = designCap,
): readonly { readonly screen: string; readonly state?: string; readonly mode: string }[] {
  // A screen fixed to one mode ("Always dark") draws the same in every mode: one picture.
  const modesOf = (screen: { readonly mode?: string }) =>
    screen.mode && doc.tokens.modes.includes(screen.mode) ? [screen.mode] : doc.tokens.modes;
  const screens = allScreens(doc);
  const defaults = screens.flatMap((screen) =>
    modesOf(screen).map((mode) => ({ screen: screen.id, mode })),
  );
  const states = screens.flatMap((screen) =>
    (screen.states ?? []).flatMap((state) =>
      modesOf(screen).map((mode) => ({ screen: screen.id, state: state.id, mode })),
    ),
  );
  return [...defaults, ...states].slice(0, cap);
}
