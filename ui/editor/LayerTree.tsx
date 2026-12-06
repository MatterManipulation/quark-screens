// The chosen screen's layers, from its root down. A row picks its layer (Shift, Ctrl or
// Cmd adds it); a double-click renames it; a drag reorders it or, over a frame's middle,
// moves it into that frame, with a line or an outline where it will land. A layer picked
// on the board opens the rows that hold it and comes into view; deep rows indent a little
// each, and a long name shows its end while the pointer is on it.
import { RenameField } from "@matter/ui";
import { type PointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Op } from "../../src/model/edit.js";
import type { DesignFile, Node } from "../../src/model/types.js";
import { Glyph, layerGlyph, layerName } from "./glyph.js";
import type { Scope } from "./hand.js";
import { holding } from "./layer-steps.js";
import { treeDropOps, type Zone, zoneAt } from "./tree-drop.js";

type Props = {
  readonly tree: Node;
  readonly scope: Scope;
  readonly label: string;
  readonly selected: ReadonlySet<string>;
  readonly components: DesignFile["components"];
  readonly onLayer: (layer: string, extend: boolean) => void;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  readonly locked?: string;
};

type Over = { readonly id: string; readonly zone: Zone };
type Drag = { readonly layer: string; readonly x: number; readonly y: number; moved: boolean };

const startAfter = 4;

/** A row's indent: a little per level, so a name six levels down still reads. */
export function indentOf(depth: number): number {
  return 6 + Math.max(0, depth - 1) * 10;
}

export function LayerTree({
  tree,
  scope,
  label,
  selected,
  components,
  onLayer,
  onApply,
  locked,
}: Props) {
  const drag = useRef<Drag | undefined>(undefined);
  const swallow = useRef(false);
  const [over, setOver] = useState<Over | undefined>();
  const [dragging, setDragging] = useState<string | undefined>();
  const [renaming, setRenaming] = useState<string | undefined>();
  const reveal = useMemo(() => holding(tree, selected), [tree, selected]);

  useEffect(() => {
    if (!locked) return;
    setRenaming(undefined);
    drag.current = undefined;
    setDragging(undefined);
    setOver(undefined);
  }, [locked]);

  const overAt = (x: number, y: number): Over | undefined => {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-layer-row]");
    const id = row?.dataset.layerRow;
    if (!row || !id) return undefined;
    const box = row.getBoundingClientRect();
    return {
      id,
      zone: zoneAt(y - box.top, box.height, row.dataset.frame === "", id === tree.id),
    };
  };

  const down = (layer: string, event: PointerEvent<HTMLButtonElement>) => {
    if (locked || event.button !== 0 || layer === tree.id || renaming) return;
    drag.current = { layer, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(event.clientX - d.x, event.clientY - d.y) < startAfter) return;
    if (!d.moved) setDragging(d.layer);
    d.moved = true;
    const next = overAt(event.clientX, event.clientY);
    const ok = next && treeDropOps(tree, scope, d.layer, next.id, next.zone);
    setOver(ok ? next : undefined);
  };
  const up = () => {
    const d = drag.current;
    drag.current = undefined;
    setDragging(undefined);
    setOver(undefined);
    if (!d?.moved) return;
    // The click a drag ends in picks nothing; no click may follow, so it lasts one task.
    swallow.current = true;
    window.setTimeout(() => {
      swallow.current = false;
    }, 0);
    const ops = over && treeDropOps(tree, scope, d.layer, over.id, over.zone);
    if (ops) onApply(ops, "Move layer");
  };
  const cancel = () => {
    drag.current = undefined;
    setDragging(undefined);
    setOver(undefined);
  };

  const row = (node: Node, depth: number) => (
    <Row
      key={node.id}
      node={node}
      depth={depth}
      root={node.id === tree.id}
      chosen={selected}
      reveal={reveal.has(node.id)}
      over={over}
      dragging={dragging}
      renaming={renaming}
      components={components}
      renderChild={(child) => row(child, depth + 1)}
      onPick={(id, extend) => {
        if (swallow.current) {
          swallow.current = false;
          return;
        }
        onLayer(id, extend);
      }}
      onRename={(id) => {
        if (!locked) setRenaming(id);
      }}
      onRenamed={(id, name) => {
        setRenaming(undefined);
        if (name)
          onApply([{ op: "set", ...scope, layers: [id], fields: { name } }], "Rename layer");
      }}
      drag={{ down, move, up, cancel }}
    />
  );
  return (
    <ul className="screens-layers" aria-label={label} data-dragging={dragging ? "" : undefined}>
      {row(tree, 1)}
    </ul>
  );
}

type RowProps = {
  readonly node: Node;
  readonly depth: number;
  readonly root: boolean;
  readonly chosen: ReadonlySet<string>;
  /** It holds a picked layer: open it. */
  readonly reveal: boolean;
  readonly over: Over | undefined;
  readonly dragging: string | undefined;
  readonly renaming: string | undefined;
  readonly components: DesignFile["components"];
  readonly renderChild: (child: Node) => ReactNode;
  readonly onPick: (id: string, extend: boolean) => void;
  readonly onRename: (id: string) => void;
  readonly onRenamed: (id: string, name: string | null) => void;
  readonly drag: {
    readonly down: (layer: string, event: PointerEvent<HTMLButtonElement>) => void;
    readonly move: (event: PointerEvent<HTMLButtonElement>) => void;
    readonly up: () => void;
    readonly cancel: () => void;
  };
};

function Row(props: RowProps) {
  const { node, depth, root, chosen, reveal, over, components, drag } = props;
  const [open, setOpen] = useState(depth < 3);
  const here = useRef<HTMLDivElement>(null);
  const picked = chosen.has(node.id);
  useEffect(() => {
    if (reveal) setOpen(true);
  }, [reveal]);
  useEffect(() => {
    if (!picked) return;
    here.current?.scrollIntoView({ block: "nearest" });
    // Stepping by keys in the list: the focus follows the pick.
    const list = here.current?.closest(".screens-layers");
    if (list?.contains(document.activeElement) && !here.current?.contains(document.activeElement))
      here.current?.querySelector<HTMLElement>("[data-layer-pick]")?.focus({ preventScroll: true });
  }, [picked]);
  const kids = node.children ?? [];
  const name = layerName(node, components);
  const frame = node.type === "frame";
  const drop = over?.id === node.id ? over.zone : undefined;
  return (
    <li>
      <div
        ref={here}
        className="screens-row screens-layer-row"
        aria-current={picked ? "true" : undefined}
        data-hidden={node.hidden === true || undefined}
        data-layer-row={node.id}
        data-frame={frame ? "" : undefined}
        data-drop={drop}
        data-dragged={props.dragging === node.id || undefined}
        style={{ paddingInlineStart: indentOf(depth) }}
      >
        {kids.length && !root ? (
          <button
            type="button"
            className="screens-disclose"
            aria-label={open ? "Fold" : "Unfold"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Glyph name="chevron-right" size={12} className={open ? "screens-turned" : undefined} />
          </button>
        ) : (
          <span className="screens-disclose" />
        )}
        {props.renaming === node.id ? (
          <RenameField
            name={name}
            label="Layer name"
            className="screens-layer-rename"
            onDone={(next) => props.onRenamed(node.id, next)}
          />
        ) : (
          <button
            type="button"
            className="screens-row-pick"
            data-layer-pick=""
            onClick={(event) =>
              props.onPick(node.id, event.shiftKey || event.metaKey || event.ctrlKey)
            }
            onDoubleClick={() => props.onRename(node.id)}
            onPointerDown={(event) => drag.down(node.id, event)}
            onPointerMove={drag.move}
            onPointerUp={drag.up}
            onPointerCancel={drag.cancel}
          >
            <Glyph name={layerGlyph(node)} size={13} className="screens-row-glyph" />
            <span className="screens-row-title">
              <span className="screens-row-name">{name}</span>
            </span>
            {node.hidden === true && <Glyph name="eye-off" size={12} className="screens-row-end" />}
          </button>
        )}
      </div>
      {(open || root) && kids.length > 0 && (
        <ul>{kids.map((child) => props.renderChild(child))}</ul>
      )}
    </li>
  );
}
