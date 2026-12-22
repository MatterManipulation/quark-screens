// The Still half of Export: which screen, state and mode, at what scale and in what format,
// beside a preview drawn by the same renderer the still is captured from.
import { MenuField, Segmented } from "@matter/ui";
import type { ReactNode } from "react";
import { allScreens, screenById } from "../../../src/model/edit.js";
import type { DesignFile } from "../../../src/model/types.js";
import { Fitted } from "../../art/Fitted.js";
import { stillSize } from "./inside.js";

export type StillChoice = {
  readonly screen: string;
  readonly state: string;
  readonly mode: string;
  readonly scale: 1 | 2;
  readonly format: "png" | "webp";
};

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The start screen's Default, in the file's first mode, at 2× as PNG. */
export function firstStill(doc: DesignFile): StillChoice {
  const screen = doc.start?.screen ?? allScreens(doc)[0]?.id ?? "";
  const own = screenById(doc, screen)?.mode;
  return {
    screen,
    state: "default",
    mode: own ?? doc.tokens.modes[0] ?? "light",
    scale: 2,
    format: "png",
  };
}

/** A visible name beside its control; the control carries its own accessible name. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="screens-export-row">
      <span className="screens-export-label" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

export function StillPane({
  doc,
  choice,
  assetUrl,
  onChange,
}: {
  doc: DesignFile;
  choice: StillChoice;
  assetUrl: (id: string) => string | undefined;
  onChange: (next: StillChoice) => void;
}) {
  const screen = screenById(doc, choice.screen);
  if (!screen) return null;
  const states = [
    { value: "default", label: "Default" },
    ...(screen.states ?? []).map((item) => ({ value: item.id, label: item.name })),
  ];
  const modes = screen.mode ? [screen.mode] : doc.tokens.modes;
  const pickScreen = (next: string) => {
    const own = screenById(doc, next)?.mode;
    const kept = doc.tokens.modes.includes(choice.mode) ? choice.mode : doc.tokens.modes[0];
    onChange({ ...choice, screen: next, state: "default", mode: own ?? kept ?? choice.mode });
  };
  return (
    <div className="screens-export-still">
      <div className="screens-export-preview">
        <Fitted
          key={`${choice.screen}/${choice.state}/${choice.mode}`}
          file={doc}
          screen={screen}
          state={choice.state === "default" ? undefined : choice.state}
          mode={choice.mode}
          assetUrl={assetUrl}
        />
      </div>
      <div className="screens-export-fields">
        <Row label="Screen">
          <MenuField
            label="Screen"
            size="sm"
            className="screens-export-menu"
            value={choice.screen}
            options={allScreens(doc).map((item) => ({ value: item.id, label: item.name }))}
            onChange={pickScreen}
          />
        </Row>
        <Row label="State">
          <MenuField
            label="State"
            size="sm"
            className="screens-export-menu"
            value={choice.state}
            options={states}
            disabled={states.length < 2}
            onChange={(state) => onChange({ ...choice, state })}
          />
        </Row>
        {modes.length > 1 && (
          <Row label="Mode">
            <Segmented
              label="Mode"
              value={choice.mode}
              options={modes.map((value) => ({ value, label: capital(value) }))}
              onChange={(mode) => onChange({ ...choice, mode })}
            />
          </Row>
        )}
        <Row label="Scale">
          <Segmented
            label="Scale"
            value={choice.scale === 1 ? "1" : "2"}
            options={[
              { value: "1", label: "1×" },
              { value: "2", label: "2×" },
            ]}
            onChange={(scale) => onChange({ ...choice, scale: scale === "1" ? 1 : 2 })}
          />
        </Row>
        <Row label="Format">
          <Segmented
            label="Format"
            value={choice.format}
            options={[
              { value: "png", label: "PNG" },
              { value: "webp", label: "WebP" },
            ]}
            onChange={(format) => onChange({ ...choice, format })}
          />
        </Row>
        <p className="screens-export-size">{stillSize(screen, choice.scale)}</p>
      </div>
    </div>
  );
}
