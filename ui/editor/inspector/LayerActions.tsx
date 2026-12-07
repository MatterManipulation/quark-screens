// The layer header's "…": acts on the picked layer as a whole. A frame becomes a
// component in place; an instance detaches or drops its overrides; a layer inside an
// instance drops its own override.
import { ActionMenu, Button, Tooltip, useActionMenu } from "@matter/ui";
import { ownParts } from "../../../src/model/library-view.js";
import type { Node } from "../../../src/model/types.js";
import { type LayerActs, useLayerActsHere } from "../clipboard/useLayerActs.js";
import { Glyph } from "../glyph.js";
import type { Target } from "./target.js";

type Act = {
  readonly label: string;
  readonly onSelect: () => void;
  readonly danger?: boolean;
  readonly disabled?: string;
};

/** The hand's acts on the picked layers: the same ones the keys run. */
function handActs(t: Target, hand: LayerActs | undefined): Act[][] {
  if (!hand || t.inside) return [];
  const paste: Act = {
    label: "Paste",
    disabled: hand.canPaste ? undefined : "Copy a layer first",
    onSelect: hand.paste,
  };
  if (t.isRoot) return [[paste]];
  const frame = t.nodes.length === 1 && t.nodes[0]?.type === "frame";
  return [
    [
      { label: "Copy", onSelect: hand.copy },
      paste,
      { label: "Duplicate", onSelect: hand.duplicate },
      { label: "Delete", danger: true, onSelect: hand.remove },
    ],
    [
      { label: "Wrap in frame", onSelect: hand.wrap },
      ...(frame ? [{ label: "Remove wrapper", onSelect: hand.unwrap }] : []),
    ],
    [
      { label: "Copy properties", onSelect: hand.copyStyle },
      {
        label: "Paste properties",
        disabled: hand.canPasteStyle ? undefined : "Copy a layer's properties first",
        onSelect: hand.pasteStyle,
      },
    ],
  ];
}

function freshId(t: Target, stem: string): string {
  const taken = ownParts(t.doc).components ?? {};
  let id = stem.slice(0, 60);
  for (let n = 2; Object.hasOwn(taken, id); n++) id = `${stem.slice(0, 56)}-${n}`;
  return id;
}

/** The layout fields an instance may set over its component's root. */
const instanceLayout = ["dir", "gap", "pad", "align", "justify", "wrap"] as const;

/** What Reset overrides sets on an instance: its props, inner overrides and own layout gone,
 * or nothing when it has none. */
export function overridesReset(node: Node): Readonly<Record<string, null>> | undefined {
  const own = [
    ...(Object.keys(node.props ?? {}).length ? ["props"] : []),
    ...(Object.keys(node.over ?? {}).length ? ["over"] : []),
    ...instanceLayout.filter((name) => node[name] !== undefined),
  ];
  return own.length ? Object.fromEntries(own.map((name) => [name, null])) : undefined;
}

function actsFor(t: Target): Act[] {
  const only = t.nodes.length === 1 ? t.nodes[0] : undefined;
  if (!only || t.isRoot) return [];
  const screen = t.screen.id;
  // Making and detaching change Default's layers, so they wait for Default.
  const inDefault = t.state === undefined;
  if (t.inside) {
    const { instance, inner } = t.inside;
    const own = instance.over?.[inner];
    return own
      ? [
          {
            label: "Reset override",
            onSelect: () =>
              t.set(
                Object.fromEntries(Object.keys(own).map((key) => [key, null])),
                "Reset override",
              ),
          },
        ]
      : [];
  }
  if (t.instance) {
    const node = t.instance.node;
    // The instance's own layout goes too: it lays out as its component does again.
    const reset = overridesReset(node);
    return [
      ...(reset
        ? [{ label: "Reset overrides", onSelect: () => t.set(reset, "Reset overrides") }]
        : []),
      ...(inDefault
        ? [
            {
              label: "Detach instance",
              onSelect: () =>
                t.apply([{ op: "detach", screen, layer: node.id }], "Detach instance"),
            },
          ]
        : []),
    ];
  }
  if (only.type !== "frame" || !inDefault) return [];
  return [
    {
      label: "Make component",
      onSelect: () =>
        t.apply(
          [
            {
              op: "make_component",
              screen,
              layer: only.id,
              id: freshId(t, only.id),
              name:
                typeof only.name === "string" && only.name
                  ? only.name
                  : `Component ${Object.keys(ownParts(t.doc).components ?? {}).length + 1}`,
            },
          ],
          "Make component",
        ),
    },
  ];
}

export function LayerActions({ t, title }: { t: Target; title: string }) {
  const own = actsFor(t);
  const groups = [...handActs(t, useLayerActsHere()), ...(own.length ? [own] : [])];
  const menu = useActionMenu({ disabled: groups.length === 0 });
  if (!groups.length) return null;
  const label = `Actions for ${title}`;
  return (
    <>
      <Tooltip label={label}>
        <Button
          size="sm"
          variant="ghost"
          className="screens-insp-glyph"
          aria-label={label}
          icon={<Glyph name="ellipsis" />}
          {...menu.button}
        />
      </Tooltip>
      <ActionMenu menu={menu} label={label} groups={groups} />
    </>
  );
}
