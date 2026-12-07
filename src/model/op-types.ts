// The edit ops' shapes as TypeScript sees them (decode.ts checks them at run time).
import type { BriefOp } from "./brief.js";
import type { ComponentOp } from "./component-ops.js";
import type { DuplicateOp } from "./duplicate.js";
import type { FixtureOp } from "./fixture-ops.js";
import type { JourneyOp } from "./journey-ops.js";
import type { MotionOp } from "./motions.js";
import type { ReplaceOp } from "./replace.js";
import type { RenameTokenOp } from "./token-rename.js";
import type { Asset, Destination, Link, RefNotes, Token } from "./types.js";
import type { BreakpointsOp } from "./width-ops.js";

export type Op =
  | {
      readonly op: "screen";
      readonly id: string;
      readonly name?: string;
      readonly page?: string;
      readonly w?: number;
      readonly h?: number | "hug";
      readonly x?: number;
      readonly y?: number;
      readonly root?: unknown;
      readonly mode?: string | null;
      readonly ends?: boolean;
      readonly ready?: boolean;
      readonly ref?: string | null;
      readonly refs?: Readonly<Record<string, string | null>>;
      readonly refNotes?: Readonly<Record<string, RefNotes | null>>;
      readonly widths?: readonly number[] | null;
      readonly insets?: readonly [number, number] | null;
      readonly from?: string;
      readonly data?: Readonly<Record<string, string | null>>;
      /** A screen (and state) drawn beneath this one; null takes it away. */
      readonly under?: Destination | null;
    }
  | { readonly op: "remove_screen"; readonly id: string }
  | { readonly op: "page"; readonly id: string; readonly name?: string; readonly at?: number }
  | { readonly op: "remove_page"; readonly id: string }
  | {
      readonly op: "layer";
      readonly screen: string;
      readonly state?: string;
      readonly node: unknown;
      readonly parent?: string;
      readonly at?: number;
    }
  | {
      readonly op: "set";
      /** The screen whose layers change; absent when `component` names where they are. */
      readonly screen?: string;
      /** In place of screen: the layers are inside this component. */
      readonly component?: string;
      readonly state?: string;
      readonly layers: readonly string[];
      readonly fields: Readonly<Record<string, unknown>>;
      /** A breakpoint: the fields change from that width up. */
      readonly at?: string;
    }
  | {
      readonly op: "remove";
      readonly screen: string;
      readonly state?: string;
      readonly layers: readonly string[];
    }
  | {
      readonly op: "move";
      readonly screen: string;
      readonly state?: string;
      readonly layer: string;
      readonly parent: string;
      readonly at?: number;
    }
  | {
      readonly op: "state";
      readonly screen: string;
      readonly id: string;
      readonly name?: string;
      readonly ends?: boolean;
      readonly keyboard?: boolean | string;
      readonly from?: string;
      readonly data?: Readonly<Record<string, string | null>>;
      readonly under?: Destination | null;
    }
  | { readonly op: "remove_state"; readonly screen: string; readonly id: string }
  | ({ readonly op: "link" } & Link)
  | {
      readonly op: "unlink";
      readonly from: Link["from"];
      readonly on?: Link["on"];
      readonly event?: string;
      readonly label?: string;
    }
  | {
      readonly op: "tokens";
      readonly modes?: readonly string[];
      readonly set?: Readonly<Record<string, Token | null>>;
    }
  | { readonly op: "start"; readonly screen: string; readonly state?: string }
  /** Link another file's saved Version as a library (the tool layer reads it), or move the link. */
  | {
      readonly op: "link_library";
      readonly id: string;
      readonly from: string;
      readonly version?: number;
    }
  | { readonly op: "unlink_library"; readonly id: string; readonly keep?: "used" | "none" }
  | ({ readonly op: "asset"; readonly id: string } & Asset)
  | DuplicateOp
  | RenameTokenOp
  | BreakpointsOp
  | ReplaceOp
  | BriefOp
  | ComponentOp
  | FixtureOp
  | JourneyOp
  | MotionOp;
