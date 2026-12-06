import { existsSync } from "node:fs";
import { type Handlers, Person } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { holdsWords } from "../archive/words.js";
import { fileName } from "../export/names.js";
import { designCases, packetBytes } from "../export/packet.js";
import { plainBytes, withExtension } from "../export/still.js";
import { defaultFolder, expandHome, freePath } from "../export/write.js";
import { type Design, FileGone, type Library } from "../service.js";
import { type Carry, withArchiveExtension } from "./carry.js";
import type { Core } from "./core.js";
import { type Entry, type InputOf, json } from "./shared.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;
type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

/** The window's exports, to a path the person already chose. */
export function libraryExports(core: Core) {
  const { library, exports, designAt } = core;
  return {
    exportPacket: Effect.fn(function* ({ file, rev, path }: LibraryIn<"exportPacket">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const at = yield* designAt(entry, rev);
      const built = yield* exports.packet(at.doc, entry.row.title, at.version);
      const whole = yield* exports.withPictures(built, at.doc, entry.row.title);
      yield* exports.savePacket(whole, path);
      return { path, bytes: packetBytes(whole) };
    }),
    exportStill: Effect.fn(function* ({ file, path, rev, ...input }: LibraryIn<"exportStill">) {
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const at = yield* designAt(entry, rev);
      const drawn = yield* exports.still(at.doc, entry.row.title, input);
      const target = withExtension(path, input.format);
      yield* exports.saveStill(target, drawn.bytes);
      return { path: target, size: drawn.size, bytes: drawn.bytes.byteLength };
    }),
  };
}

/** The agent's export: a code packet, a still or the whole file, each confirmed first. */
export function designExport(core: Core, carry: Carry) {
  const { exports, resolve, designAt } = core;

  /** The file whole as a `.screens` archive, for another Matter: always its current state,
   * with every Version, note and picture. */
  const exportFile = (entry: Entry, to: string | undefined) =>
    Effect.gen(function* () {
      const title = entry.row.title;
      const archive = yield* carry.archiveOf(entry);
      const path = withArchiveExtension(
        to ? expandHome(to) : freePath(defaultFolder(), `${fileName(title)}.screens`),
      );
      const replaces = existsSync(path);
      const size = plainBytes(archive.bytes.byteLength);
      yield* Person.confirm({
        title: replaces ? "Replace this file?" : `Save a copy of ${title}?`,
        rows: [
          { label: replaces ? "Replaces" : "File", value: path, ...(replaces && { warn: true }) },
          { label: "Holds", value: holdsWords(archive.manifest.counts) },
          { label: "Size", value: size },
        ],
        confirmLabel: replaces ? "Replace" : "Save",
      });
      // Replaces only what the person saw it would replace.
      yield* carry.writeArchive(path, archive.bytes, replaces);
      return json({
        saved: path,
        size,
        holds: holdsWords(archive.manifest.counts),
        open: "In another Matter: create with from set to this path.",
        ...(archive.notCarried.length && { notCarried: archive.notCarried }),
      });
    });

  return {
    export: Effect.fn(function* ({ file, kind, version, to, ...input }: DesignIn<"export">) {
      const entry = yield* resolve(file);
      if (kind === "file") return yield* exportFile(entry, to);
      const at = yield* designAt(entry, version);
      const title = entry.row.title;
      if (kind === "packet") {
        const built = yield* exports.packet(at.doc, title, at.version);
        const folder = to ? expandHome(to) : freePath(defaultFolder(), fileName(`${title} packet`));
        yield* exports.checkFolder(folder);
        const size = plainBytes(packetBytes(built));
        yield* Person.confirm({
          title: `Export ${title}'s code packet?`,
          rows: [
            { label: "Folder", value: folder },
            { label: "From", value: `Version ${at.version}` },
            {
              label: "Holds",
              value: `${built.screens} screens as React and CSS with pictures of each, tokens for web, Android and iOS, assets, spec`,
            },
            {
              label: "Size",
              value: `${size} and ${designCases(at.doc).length} pictures`,
            },
          ],
          confirmLabel: "Export",
        });
        yield* exports.savePacket(yield* exports.withPictures(built, at.doc, title), folder);
        return json({
          saved: folder,
          version: at.version,
          size,
          run: "cd app && npm install && npm run dev",
          ...(built.notCarried.length && { notCarried: built.notCarried }),
        });
      }
      const drawn = yield* exports.still(at.doc, title, input);
      const { plan } = drawn;
      const path = withExtension(
        to ? expandHome(to) : freePath(defaultFolder(), plan.name),
        plan.format,
      );
      yield* exports.checkStill(path);
      const replaces = existsSync(path);
      const format = `${plan.format === "webp" ? "WebP" : "PNG"}, ${plan.scale}×`;
      const size = `${drawn.size}, ${plainBytes(drawn.bytes.byteLength)}`;
      yield* Person.confirm({
        title: replaces ? "Replace this file?" : `Export a still of ${title}?`,
        rows: [
          {
            label: replaces ? "Replaces" : "File",
            value: path,
            ...(replaces && { warn: true }),
          },
          { label: "Format", value: format },
          { label: "Size", value: size },
        ],
        confirmLabel: replaces ? "Replace" : "Export",
      });
      yield* exports.saveStill(path, drawn.bytes);
      return json({ saved: path, format, size, fonts: drawn.fonts });
    }),
  };
}
