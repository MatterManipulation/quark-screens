// A picture layer's picture: one well, menu and upload button, or, for art whose colours differ
// by mode, one well per mode as the tokens panel sets a value per mode. Turning per-mode on keeps
// the picture in every mode, so nothing drawn changes until a mode gets its own.
import { problemOf } from "@matter/sdk";
import { useCall } from "@matter/sdk/window";
import { MenuField, ProblemNotice } from "@matter/ui";
import { useEffect, useRef, useState } from "react";
import { assetPath, maxAssetBytes } from "../../../src/model/files.js";
import {
  isPictureByMode,
  joinModes,
  splitByMode,
  withModePicture,
} from "../../../src/model/picture-modes.js";
import type { DesignFile } from "../../../src/model/types.js";
import { Library } from "../../../src/service.js";
import { Glyph } from "../glyph.js";
import { GlyphButton, Row } from "./parts.js";
import type { Pictures } from "./ReferenceSection.js";
import { assetExtensions, baseName, toBase64 } from "./references.js";
import type { Target } from "./target.js";
import { isMixed } from "./values.js";

type Problem = { readonly code?: string; readonly message: string; readonly guidance?: string };

const title = (mode: string) => (mode ? `${mode[0]?.toUpperCase()}${mode.slice(1)}` : mode);

function urlOf(doc: DesignFile, pictures: Pictures | undefined, id: string | undefined) {
  const asset = id === undefined ? undefined : doc.assets?.[id];
  if (!asset || !pictures || id === undefined) return undefined;
  return pictures.client.fileUrl(assetPath(pictures.dir, id, asset.type));
}

/** The picture itself, small, over a checker that shows where it is see-through. */
function Well({ url, inherited }: { url: string | undefined; inherited?: boolean }) {
  return (
    <span className="screens-pic-well" data-inherited={inherited || undefined} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} /> : <Glyph name="image" size={12} />}
    </span>
  );
}

/** Mounted only when a live QuarkClient is present, so pure Inspector tests need no provider. */
function UploadPictureButton({
  t,
  pictures,
  modes,
  mode,
  byMode,
  sending,
  runRef,
  onSending,
  onProblem,
}: {
  t: Target;
  pictures: Pictures;
  modes: readonly string[];
  mode?: string;
  byMode: boolean;
  sending: boolean;
  runRef: { current: number };
  onSending: (busy: boolean) => void;
  onProblem: (problem: Problem | undefined) => void;
}) {
  const add = useCall(Library.addAsset);
  const latest = useRef(t);
  latest.current = t;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const upload = async () => {
    if (sending) return;
    const run = ++runRef.current;
    const startedKey = latest.current.key;
    const startedApply = latest.current.apply;
    const startedByMode = byMode;
    const stale = () => !mounted.current || runRef.current !== run;
    onProblem(undefined);
    onSending(true);
    try {
      const path = await pictures.client.pickFile({
        title: mode ? `Upload ${mode} picture` : "Upload picture or SVG",
        extensions: [...assetExtensions],
      });
      if (!path || stale()) return;
      const answer = await fetch(pictures.client.fileUrl(path));
      if (stale()) return;
      if (!answer.ok) return onProblem({ message: "Screens couldn't read that file." });
      const bytes = new Uint8Array(await answer.arrayBuffer());
      if (stale()) return;
      if (!bytes.length || bytes.length > maxAssetBytes)
        return onProblem({ message: "Use a file of up to 8 MB." });
      const name = [...baseName(path)].slice(0, 120).join("");
      const sent = await add.run({ name, data: toBase64(bytes) });
      if (stale()) return;
      if (!sent.ok) {
        if (sent.problem) onProblem(sent.problem as Problem);
        return;
      }
      const now = latest.current;
      // Refuse to apply if the layer selection, breakpoint editor callback, or per-mode state moved.
      if (now.key !== startedKey || now.apply !== startedApply) return;
      const { id, ...meta } = sent.value;
      const nowValue = now.get("src");
      const nowByMode = !isMixed(nowValue) && isPictureByMode(nowValue) && modes.length > 1;
      if (nowByMode !== startedByMode) return;
      const nextSrc =
        mode && nowByMode && !isMixed(nowValue) && isPictureByMode(nowValue)
          ? withModePicture(nowValue, mode, id, modes)
          : id;
      const refused = now.apply(
        [
          { op: "asset", id, ...meta, name },
          now.component
            ? {
                op: "set",
                component: now.component.id,
                layers: now.nodes.map((node) => node.id),
                fields: { src: nextSrc },
              }
            : {
                op: "set",
                screen: now.screen.id,
                ...(now.state && { state: now.state }),
                layers: now.nodes.map((node) => node.id),
                fields: { src: nextSrc },
              },
        ],
        mode ? `Upload ${mode} picture` : "Upload picture",
      );
      if (refused) onProblem({ message: refused });
    } catch (error) {
      if (!stale()) onProblem(problemOf(error) as Problem);
    } finally {
      if (!stale()) onSending(false);
    }
  };

  return (
    <GlyphButton
      label={mode ? `Upload ${mode} picture or SVG` : "Upload picture or SVG"}
      glyph="upload"
      disabled={sending}
      onPress={() => void upload()}
    />
  );
}

export function PictureField({ t, pictures }: { t: Target; pictures?: Pictures }) {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>();
  const runRef = useRef(0);

  const assets = Object.entries(t.doc.assets ?? {}).filter(
    ([, asset]) => asset.type !== "font/woff2",
  );
  const value = t.get("src");
  const mixed = isMixed(value);
  // A screen that always shows one mode draws one picture; so does a file of one mode.
  const modes = t.screen.mode ? [] : t.doc.tokens.modes;
  const byMode = !mixed && isPictureByMode(value) && modes.length > 1;
  const one = mixed ? undefined : joinModes(value, t.doc.tokens.modes);

  // Invalidate any in-flight upload and clear stale errors when selection, breakpoint, or mode changes.
  useEffect(() => {
    runRef.current += 1;
    setSending(false);
    setProblem(undefined);
  }, [t.key, t.apply, byMode]);

  const options = (empty: string) => [
    { value: "", label: assets.length ? empty : "No pictures in this file" },
    ...assets.map(([id, asset]) => ({
      value: id,
      label: asset.alias ?? asset.name,
      description: `${asset.alias ? `${asset.name}, ` : ""}${asset.w} × ${asset.h}`,
    })),
  ];

  const toggle = modes.length > 1 && (
    <GlyphButton
      label={byMode ? "One picture in every mode" : "A picture per mode"}
      glyph="sun-moon"
      pressed={byMode}
      disabled={sending || mixed || one === undefined}
      onPress={() => {
        setProblem(undefined);
        t.set(
          { src: byMode ? (one ?? null) : (splitByMode(value, modes) ?? null) },
          byMode ? "Use one picture" : "Use a picture per mode",
        );
      }}
    />
  );

  if (!byMode)
    return (
      <>
        <Row label="Picture" changed={t.changed.has("src")}>
          <Well url={urlOf(t.doc, pictures, one)} />
          <MenuField
            size="sm"
            label="Picture"
            className="screens-insp-menu screens-insp-wide"
            disabled={sending || assets.length === 0}
            value={one ?? ""}
            options={options("None")}
            onChange={(src) => {
              setProblem(undefined);
              t.set({ src: src || null }, "Change picture");
            }}
          />
          {pictures && (
            <UploadPictureButton
              t={t}
              pictures={pictures}
              modes={modes}
              byMode={byMode}
              sending={sending}
              runRef={runRef}
              onSending={setSending}
              onProblem={setProblem}
            />
          )}
          {toggle}
        </Row>
        {problem && <ProblemNotice problem={problem} />}
      </>
    );

  const first = modes[0] ?? "";
  return (
    <>
      <Row label="Picture" changed={t.changed.has("src")}>
        <span className="screens-pic-note">A picture per mode</span>
        {toggle}
      </Row>
      {modes.map((mode) => {
        const own = value[mode];
        const shown = own ?? value[first];
        return (
          <div key={mode} className="screens-pic-mode" data-current={mode === t.mode || undefined}>
            <Row label={title(mode)}>
              <Well url={urlOf(t.doc, pictures, shown)} inherited={own === undefined} />
              <MenuField
                size="sm"
                label={`Picture in ${mode}`}
                className="screens-insp-menu screens-insp-wide"
                disabled={sending}
                value={own ?? ""}
                options={options(mode === first ? "None" : `Same as ${title(first)}`)}
                onChange={(id) => {
                  setProblem(undefined);
                  t.set(
                    { src: withModePicture(value, mode, id, modes) },
                    `Change the ${mode} picture`,
                  );
                }}
              />
              {pictures && (
                <UploadPictureButton
                  t={t}
                  pictures={pictures}
                  modes={modes}
                  mode={mode}
                  byMode={byMode}
                  sending={sending}
                  runRef={runRef}
                  onSending={setSending}
                  onProblem={setProblem}
                />
              )}
            </Row>
          </div>
        );
      })}
      {problem && <ProblemNotice problem={problem} />}
    </>
  );
}
