// Nothing picked: the file's project assets (PNG, JPEG, WebP, GIF, SVG) as a calm visual grid
// between Brief and Tokens, with search, usage counts, open-on-click, and Upload.
import "./assets.css";
import { problemOf } from "@matter/sdk";
import { useCall } from "@matter/sdk/window";
import { ProblemNotice, SearchField } from "@matter/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Op } from "../../../src/model/edit.js";
import { assetPath, maxAssetBytes } from "../../../src/model/files.js";
import type { Asset, DesignFile } from "../../../src/model/types.js";
import { Library } from "../../../src/service.js";
import { customFontFamily, registerDocFonts } from "../../art/fonts.js";
import { Glyph } from "../glyph.js";
import { GlyphButton } from "../inspector/parts.js";
import type { Pictures } from "../inspector/ReferenceSection.js";
import { baseName, projectAssetExtensions, toBase64 } from "../inspector/references.js";
import { assetCatalog, filterAssets } from "./model.js";

type Problem = { readonly code?: string; readonly message: string; readonly guidance?: string };
const SEARCH_FROM = 8;

export type AssetUpload = {
  readonly sending: boolean;
  readonly problem: Problem | undefined;
  readonly setProblem: (problem: Problem | undefined) => void;
  readonly upload: (onAdded?: () => void) => void;
};

/**
 * Holds the project-asset upload lifecycle at Inspector scope so selecting a screen or layer
 * in the same file never aborts an in-flight upload; switching files invalidates it cleanly.
 */
export function useAssetUpload(
  pictures: Pictures,
  onApply: (ops: readonly Op[], label: string) => string | undefined,
): AssetUpload {
  const add = useCall(Library.addAsset);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>();
  const latestApply = useRef(onApply);
  latestApply.current = onApply;
  const latestPictures = useRef(pictures);
  latestPictures.current = pictures;
  const runRef = useRef(0);
  const mounted = useRef(true);
  const busyRef = useRef(false);

  useEffect(() => {
    mounted.current = true;
    runRef.current += 1;
    busyRef.current = false;
    setSending(false);
    setProblem(undefined);
    return () => {
      mounted.current = false;
      runRef.current += 1;
    };
  }, [pictures.dir]);

  const upload = useCallback(
    (onAdded?: () => void) => {
      if (busyRef.current) return;
      const run = ++runRef.current;
      const stale = () => !mounted.current || runRef.current !== run;
      const pic = latestPictures.current;
      busyRef.current = true;
      setProblem(undefined);
      setSending(true);
      void (async () => {
        try {
          const path = await pic.client.pickFile({
            title: "Add project asset",
            extensions: [...projectAssetExtensions],
          });
          if (!path || stale()) return;
          const answer = await fetch(pic.client.fileUrl(path));
          if (stale()) return;
          if (!answer.ok) return setProblem({ message: "Screens couldn't read that file." });
          const bytes = new Uint8Array(await answer.arrayBuffer());
          if (stale()) return;
          if (!bytes.length || bytes.length > maxAssetBytes)
            return setProblem({ message: "Use a file of up to 8 MB." });
          const name = [...baseName(path)].slice(0, 120).join("");
          const sent = await add.run({ name, data: toBase64(bytes) });
          if (stale()) return;
          if (!sent.ok) {
            if (sent.problem) setProblem(sent.problem as Problem);
            return;
          }
          const { id, ...meta } = sent.value;
          const refused = latestApply.current([{ op: "asset", id, ...meta, name }], "Add asset");
          if (refused) setProblem({ message: refused });
          else onAdded?.();
        } catch (error) {
          if (!stale()) setProblem(problemOf(error) as Problem);
        } finally {
          if (!stale()) {
            busyRef.current = false;
            setSending(false);
          }
        }
      })();
    },
    [add],
  );

  return { sending, problem, setProblem, upload };
}

export function AssetsPanel({
  doc,
  pictures,
  upload,
}: {
  doc: DesignFile;
  pictures?: Pictures;
  upload?: AssetUpload;
}) {
  const entries = useMemo(() => assetCatalog(doc), [doc]);
  const [open, setOpen] = useState(entries.length > 0);
  const [query, setQuery] = useState("");
  const [localProblem, setLocalProblem] = useState<Problem | undefined>();
  const dir = pictures?.dir;
  useEffect(() => {
    setQuery("");
    setLocalProblem(undefined);
  }, [dir]);
  useEffect(() => {
    if (entries.length === 0 && query) setQuery("");
  }, [entries.length, query]);

  useEffect(() => {
    if (!pictures) return;
    void registerDocFonts(doc, (id) => {
      const asset = doc.assets?.[id];
      return asset ? pictures.client.fileUrl(assetPath(pictures.dir, id, asset.type)) : undefined;
    });
  }, [doc, pictures]);

  const showSearch = entries.length >= SEARCH_FROM || query.length > 0;
  const shown = useMemo(
    () => (showSearch ? filterAssets(entries, query) : entries),
    [entries, query, showSearch],
  );
  const problem = upload?.problem ?? localProblem;

  const openFile = (id: string, type: Asset["type"]) => {
    if (!pictures) return;
    pictures.client.openPath(assetPath(pictures.dir, id, type)).catch((error: unknown) => {
      const next = problemOf(error) as Problem;
      if (upload) upload.setProblem(next);
      else setLocalProblem(next);
    });
  };

  return (
    <section className="screens-assets" aria-label="Assets">
      <div className="screens-assets-bar">
        <button
          type="button"
          className="screens-assets-head"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="screens-assets-title">Assets</span>
          {entries.length > 0 && <span className="screens-assets-count">{entries.length}</span>}
          <Glyph name={open ? "chevron-down" : "chevron-right"} size={12} />
        </button>
        {pictures && upload && (
          <GlyphButton
            label="Upload picture or font"
            glyph="upload"
            busy={upload.sending}
            onPress={() => upload.upload(() => setOpen(true))}
          />
        )}
      </div>
      {problem && (
        <div className="screens-assets-problem">
          <ProblemNotice problem={problem} />
        </div>
      )}
      {open && (
        <div className="screens-assets-body">
          {showSearch && (
            <SearchField
              value={query}
              onValue={setQuery}
              placeholder="Filter assets"
              label="Filter assets"
            />
          )}
          {shown.length === 0 ? (
            <p className="screens-assets-empty">
              {entries.length === 0
                ? "No assets yet. Upload PNG, JPEG, WebP, GIF, SVG or WOFF2 font."
                : "No assets match that filter."}
            </p>
          ) : (
            <ul className="screens-assets-grid">
              {shown.map((entry) => {
                const isFont = entry.asset.type === "font/woff2";
                const family = isFont ? customFontFamily(entry.asset) : undefined;
                const url = pictures
                  ? pictures.client.fileUrl(assetPath(pictures.dir, entry.id, entry.asset.type))
                  : undefined;
                const usage = isFont
                  ? entry.uses > 0
                    ? `${entry.uses} ${entry.uses === 1 ? "use" : "uses"}`
                    : "Unused"
                  : entry.uses > 0
                    ? `${entry.uses} ${entry.uses === 1 ? "layer" : "layers"}`
                    : entry.refs > 0
                      ? "Reference"
                      : "Unused";
                const sizeLabel = isFont
                  ? entry.asset.style === "italic"
                    ? `${entry.asset.weight ?? "400"} italic`
                    : (entry.asset.weight ?? "400")
                  : `${entry.asset.w}×${entry.asset.h}`;
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className="screens-asset-card"
                      title={`${entry.label} · ${entry.kind} ${sizeLabel} · ${usage}`}
                      onClick={() => openFile(entry.id, entry.asset.type)}
                    >
                      <span
                        className="screens-asset-thumb"
                        data-font={isFont || undefined}
                        aria-hidden="true"
                      >
                        {isFont ? (
                          <span
                            className="screens-asset-font"
                            style={{
                              fontFamily: `"${family}"`,
                              fontStyle: entry.asset.style ?? "normal",
                            }}
                          >
                            Aa
                          </span>
                        ) : url ? (
                          <img src={url} alt="" draggable={false} />
                        ) : (
                          <Glyph name="image" size={16} />
                        )}
                      </span>
                      <span className="screens-asset-name">{entry.label}</span>
                      <span className="screens-asset-meta">
                        {entry.kind} · {sizeLabel} · {usage}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
