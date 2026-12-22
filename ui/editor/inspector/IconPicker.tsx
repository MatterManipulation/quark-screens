// An icon by its look: the current glyph and name; pressing opens a search over the
// bundled icons (Lucide and Matter's own) drawn as a grid, arrows moving through it.
import { SearchField, usePopoverMenu } from "@matter/ui";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { isIcon, searchIcons } from "../../../src/model/icons.js";
import { Glyph } from "../glyph.js";
import { isMixed } from "./values.js";

const columns = 7;
/** What the grid offers before anything is typed: the glyphs screens use most. */
const common = [
  "arrow-left",
  "arrow-right",
  "chevron-left",
  "chevron-right",
  "x",
  "check",
  "plus",
  "search",
  "settings",
  "user",
  "house",
  "heart",
  "star",
  "bell",
  "camera",
  "qr-code",
  "scan-line",
  "smartphone",
  "laptop",
  "wifi",
  "lock",
  "mail",
  "trash",
  "pencil",
  "share",
  "download",
  "info",
  "circle-alert",
  "menu",
  "ellipsis",
  "sun",
  "moon",
  "matter:mark",
  "matter:logo",
  "matter:quarks",
  "matter:gluon",
  "matter:agent",
  "matter:away",
  "matter:waiting",
  "matter:current",
  "matter:theme",
  "matter:linux",
  "matter:mini-pc",
  "matter:workstation",
  "matter:help",
  "matter:question",
  "matter:link",
  "matter:devices",
  "matter:fast",
  "matter:stop",
].filter(isIcon);

export function iconWords(name: string): string {
  return name.replace(/^matter:/, "Matter ").replace(/-/g, " ");
}

export function IconPicker({
  value,
  onCommit,
}: {
  value: unknown;
  onCommit: (name: string) => void;
}) {
  const menu = usePopoverMenu();
  const name = typeof value === "string" ? value : undefined;
  const words = isMixed(value) ? "Mixed" : name ? iconWords(name) : "None";
  return (
    <span ref={menu.wrap} className="matter-menu-field screens-icon-pick">
      <button
        ref={menu.trigger}
        type="button"
        className="screens-color-button"
        aria-label={`Icon: ${words}`}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <span className="screens-icon-pick-glyph" aria-hidden="true">
          {name && <Glyph name={name} size={14} />}
        </span>
        <span className="screens-color-words" data-plain="">
          {words}
        </span>
      </button>
      {menu.open && <IconGrid current={name} menu={menu} onPick={onCommit} />}
    </span>
  );
}

function IconGrid({
  current,
  menu,
  onPick,
}: {
  current: string | undefined;
  menu: ReturnType<typeof usePopoverMenu>;
  onPick: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [lit, setLit] = useState<string | undefined>(current);
  const search = useRef<HTMLInputElement>(null);
  const found = query.trim() ? searchIcons(query, 56) : common;
  const names = current && !query.trim() && !found.includes(current) ? [current, ...found] : found;

  // The search takes the focus, after usePopoverMenu has put it on the chosen glyph.
  useEffect(() => {
    const frame = requestAnimationFrame(() => search.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const cells = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=option]")];
    const inField = (event.target as HTMLElement).closest("input");
    if (inField) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        cells[0]?.focus();
      }
      return;
    }
    const at = cells.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns,
      ArrowUp: -columns,
    };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    const next = at + move;
    if (next < 0) search.current?.focus();
    else cells[Math.min(cells.length - 1, next)]?.focus();
  };

  return (
    <div
      role="dialog"
      aria-label="Choose an icon"
      className="matter-menu screens-pop screens-icon-pop"
      onKeyDown={onKeyDown}
    >
      <SearchField
        ref={search}
        label="Search icons"
        value={query}
        onValue={setQuery}
        className="screens-pop-search"
      />
      <div className="screens-icon-grid" role="listbox" aria-label="Icons">
        {names.map((name) => (
          <button
            key={name}
            type="button"
            role="option"
            aria-selected={name === current}
            aria-label={iconWords(name)}
            className="screens-icon-cell"
            onMouseEnter={() => setLit(name)}
            onFocus={() => setLit(name)}
            onClick={() => {
              if (name !== current) onPick(name);
              menu.close();
            }}
          >
            <Glyph name={name} size={16} />
          </button>
        ))}
      </div>
      <p className="screens-icon-name" aria-hidden="true">
        {names.length === 0
          ? "No icon matches."
          : lit && names.includes(lit)
            ? iconWords(lit)
            : " "}
      </p>
    </div>
  );
}
