// New file dialog: auto-focused title (Enter creates right away) + visual starter cards
// showing each curated system's ground, surface, accent, corners, and display face.
import "./new-file.css";
import { Button, ModalBackdrop, ModalPanel, ProblemNotice, TextField } from "@matter/ui";
import { useEffect, useState } from "react";
import type { StarterName } from "../../src/model/starters.js";
import { starterPreviews } from "../../src/model/style-dials.js";
import { registerFonts } from "../art/fonts.js";

type Props = {
  readonly title: string;
  readonly busy?: boolean;
  readonly problem: Parameters<typeof ProblemNotice>[0]["problem"];
  readonly onCancel: () => void;
  readonly onDone: (name: string, starter: StarterName) => void;
};

export function NewFileDialog({ title, busy, problem, onCancel, onDone }: Props) {
  const [name, setName] = useState("Untitled");
  const [starter, setStarter] = useState<StarterName>("neutral");

  useEffect(() => {
    void registerFonts();
  }, []);

  const done = () => {
    if (name.trim() && !busy) onDone(name.trim(), starter);
  };

  return (
    <ModalBackdrop onClose={onCancel}>
      <ModalPanel aria-label={title} width="medium">
        <form
          className="screens-dialog screens-new-file"
          onSubmit={(event) => {
            event.preventDefault();
            done();
          }}
        >
          <h2>{title}</h2>
          <TextField
            aria-label="File name"
            value={name}
            maxLength={120}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              done();
            }}
          />
          <div className="screens-starters-grid">
            {starterPreviews.map((item) => {
              const active = item.id === starter;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  className="screens-starter-card"
                  data-active={active || undefined}
                  title={item.tagline}
                  onClick={() => setStarter(item.id)}
                >
                  <span
                    className="screens-starter-swatch"
                    aria-hidden="true"
                    style={{ background: item.ground, borderColor: item.line }}
                  >
                    <span
                      className="screens-starter-mini"
                      style={{
                        background: item.surface,
                        borderColor: item.line,
                        borderRadius: item.radius,
                      }}
                    >
                      <span
                        className="screens-starter-aa"
                        style={{ color: item.text, fontFamily: `"${item.displayFont}"` }}
                      >
                        Aa
                      </span>
                      <span className="screens-starter-pill" style={{ background: item.accent }} />
                    </span>
                  </span>
                  <span className="screens-starter-name">{item.label}</span>
                </button>
              );
            })}
          </div>
          <ProblemNotice problem={problem} />
          <div className="screens-dialog-actions">
            <Button onClick={onCancel}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!name.trim() || busy}>
              Create
            </Button>
          </div>
        </form>
      </ModalPanel>
    </ModalBackdrop>
  );
}
