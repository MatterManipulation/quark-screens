import { defineCommands, defineService } from "@matter/sdk";
import * as Schema from "effect/Schema";
import { views } from "../ui/views.js";
import { findingKinds } from "./model/findings.js";
import {
  ActRefused,
  AssetRefused,
  ChangeNotYours,
  ComponentGone,
  CopyGone,
  DeleteMoved,
  EditRejected,
  ExportFailed,
  ExportRefused,
  FileChanged,
  FileGone,
  ImportRefused,
  JourneyGone,
  LayerGone,
  MotionGone,
  NoteGone,
  NoteNotYours,
  OptionGone,
  PictureFailed,
  ProposalChanged,
  ProposalClashes,
  ProposalGone,
  ScreenGone,
  StateGone,
  StoreFailed,
  VersionGone,
  WidthGone,
} from "./service-errors.js";

export {
  ActRefused,
  AssetRefused,
  ChangeNotYours,
  ComponentGone,
  CopyGone,
  DeleteMoved,
  EditRejected,
  ExportFailed,
  ExportRefused,
  FileChanged,
  FileGone,
  ImportRefused,
  JourneyGone,
  LayerGone,
  MotionGone,
  NoteGone,
  NoteNotYours,
  OptionGone,
  PictureFailed,
  ProposalChanged,
  ProposalClashes,
  ProposalGone,
  ScreenGone,
  StateGone,
  StoreFailed,
  VersionGone,
  WidthGone,
};

const id = Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(64));
const title = Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(120));
const note = Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200));
const rev = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));
/** Each answer that has more says which cursor to send, so no description repeats it. */
const cursor = Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)));
/** Said where agents start; the other tools take the same and are given what these answered. */
const fileRef = id.annotate({ description: "File ID or exact title." });
const optional = Schema.optionalKey;
/** A file with hundreds of large Versions takes minutes to leave or enter whole. */
const carryTime = "10 minutes";
const exportPath = Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(4096));
const stillScale = Schema.Literals([1, 2]);
const stillFormat = Schema.Literals(["png", "webp"]);

export const starterChoice = Schema.Literals([
  "neutral",
  "editorial",
  "botanical",
  "technical",
  "glass",
  "minimal",
  "matter",
  "android",
  "empty",
]);

const FileSummary = Schema.Struct({
  id,
  title,
  updated: Schema.Finite,
  screens: Schema.Int,
  pages: Schema.Int,
  /** Its own components and tokens: what linking it as a library would bring. */
  components: Schema.Int,
  tokens: Schema.Int,
  /** Its newest Version saved on purpose: a file linking it is offered this one. */
  latestSavedRev: optional(rev),
  rev,
  archived: optional(Schema.Literal(true)),
  proposal: optional(Schema.Literal(true)),
  /** Where its first screen's picture would come from, for the library. */
  cover: optional(Schema.String),
});
export type FileSummary = typeof FileSummary.Type;

/** A file in Deleted: kept until restored or deleted for good. */
const DeletedSummary = Schema.Struct({ id, title, deleted: Schema.Finite, screens: Schema.Int });
export type DeletedSummary = typeof DeletedSummary.Type;

const SafetyCopy = Schema.Struct({
  name: Schema.String,
  at: Schema.Finite,
  reason: Schema.Literals(["timer", "update", "delete", "import", "cleanup"]),
  /** The file the act was about. */
  about: optional(Schema.String),
  files: Schema.Array(
    Schema.Struct({ id: Schema.String, title: Schema.String, deleted: optional(Schema.Finite) }),
  ),
});
export type SafetyCopy = typeof SafetyCopy.Type;

const Author = Schema.Struct({
  kind: Schema.Literals(["person", "matter", "quark", "outside"]),
  id: optional(Schema.String),
  name: Schema.String,
});

/** One keepable piece of a proposal (src/model/partial.ts), for Compare's checklist. */
const PartWire = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["screen", "token", "component", "link", "picture", "page", "other"]),
  name: Schema.String,
  change: Schema.Literals(["added", "changed", "removed"]),
  needs: Schema.Array(Schema.String),
});
export type PartWire = typeof PartWire.Type;

/**
 * One thing the person judges in a single waiting change: a screen or a component it changes,
 * with the parts that come along, or `rest`: every part no other card needs, as one.
 */
const CardWire = Schema.Struct({
  /** What an answer names: the card's own part ID (`screen:home`, `component:dock`), or `rest`. */
  id: Schema.String,
  kind: Schema.Literals(["screen", "component", "rest"]),
  change: Schema.Literals(["added", "changed", "removed"]),
  /** The agent's words; the part's name and the change's note where it gave none. */
  title: Schema.String,
  look: Schema.String,
  /** A screen card's picture: the screen, and the state and mode it shows the change in. */
  screen: optional(id),
  state: optional(id),
  mode: optional(id),
  /** The layer the picture is fitted to, when the agent named one. */
  layer: optional(Schema.String),
  /** A component card's component. */
  component: optional(id),
  /** Names of the parts that come with this card: what it needs and no other card holds. */
  brings: Schema.Array(Schema.String),
  /** For `rest`: the parts it holds, by ID, drawn as rows. */
  parts: Schema.Array(Schema.String),
});
export type CardWire = typeof CardWire.Type;

/** The person's answer to one card; `words` go to the agent with whichever verdict, and Almost needs them. */
const CardAnswer = Schema.Struct({
  card: Schema.String.check(Schema.isMaxCodePoints(2000)),
  verdict: Schema.Literals(["keep", "almost", "drop"]),
  words: optional(Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(600))),
});
export type CardAnswer = typeof CardAnswer.Type;

/** What to look for on one changed screen or component, in the agent's words; `story` says how. */
const StoryLine = Schema.Struct({
  screen: optional(id),
  component: optional(id),
  /** Where the change shows, and the layer the picture is fitted to, so a small one is seen. */
  state: optional(id),
  mode: optional(id),
  layer: optional(Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200))),
  title: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(60)),
  look: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200)),
});
export type StoryLine = typeof StoryLine.Type;

/** A design, or a change to one, in parts (src/model/parts.ts): JSON texts, as states carry
 * plain values. */
const Parts = Schema.Record(Schema.String, Schema.String);

const partIds = Schema.Array(Schema.String.check(Schema.isMaxCodePoints(2000))).check(
  Schema.isMaxLength(4000),
);

export const ProposalWire = Schema.Struct({
  id,
  base: rev,
  /** The proposal's own revision: Keep names it, so later agent edits aren't kept unseen. */
  rev,
  by: Author,
  note: Schema.String,
  at: Schema.Finite,
  /** One unnamed change, or the agent's named options on the same base. */
  options: Schema.Array(
    Schema.Struct({
      /** Empty for a change without options. */
      name: Schema.String,
      /** What Keep would change: laid over the file's `doc`, the design Keep would make. */
      patch: Parts,
      /** Screens it changes, by ID, for Compare. */
      screens: Schema.Array(Schema.String),
      tokens: Schema.Int,
      /** Layers, screens, components or tokens it promised to leave as they are. */
      boundary: optional(Schema.Array(Schema.String)),
      /** What it changes, part by part, for a partial Keep. */
      parts: optional(Schema.Array(PartWire)),
      /** A single change as cards to judge one at a time; absent for named options. */
      cards: optional(Schema.Array(CardWire)),
    }),
  ),
});
export type ProposalWire = typeof ProposalWire.Type;
export type OptionWire = ProposalWire["options"][number];

export const OpenFile = Schema.Struct({
  id,
  title,
  rev,
  doc: Parts,
  touched: Schema.Boolean,
  proposals: Schema.Array(ProposalWire),
  /** What made this revision, when it was a Keep, restore or agent edit: Undo names it. */
  last: optional(
    Schema.Struct({
      rev,
      kind: Schema.Literals(["keep", "restore", "agent"]),
      /** Whose change was kept, or who restored. */
      by: Schema.String,
      /** The kept proposal, whose notes Undo reopens. */
      proposal: optional(Schema.String),
      /** The Version restored. */
      version: optional(rev),
    }),
  ),
  /** The last time an agent took back its waiting change (or one option), for the window to say. */
  tookBack: optional(
    Schema.Struct({ by: Schema.String, option: optional(Schema.String), at: Schema.Finite }),
  ),
});
export type OpenFile = typeof OpenFile.Type;

/** What a card at rest draws (src/model/still.ts). */
const StillFile = Schema.Struct({
  drawn: Parts,
  /** The names of all the file's screens, as JSON text. */
  names: Schema.String,
});
export type StillFile = typeof StillFile.Type;

export const VersionWire = Schema.Struct({
  rev,
  at: Schema.Finite,
  note: Schema.String,
  kind: Schema.Literals(["create", "person", "agent", "keep", "restore"]),
  by: Schema.NullOr(Author),
  /** Saved on purpose (Save a version, save_version, Keep), not cut automatically. */
  saved: optional(Schema.Literal(true)),
});

/** A linked library's ID in the file: what its components are prefixed with (`matter.button`). */
const kit = Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(32));

/** What a library update drops that the file still uses (src/model/library-update.ts). */
const BrokenWire = Schema.Struct({
  kind: Schema.Literals(["component", "variant", "token", "motion"]),
  /** `<kit>.<id>` for a component, the token's name for a token. */
  id: Schema.String,
  name: optional(Schema.String),
  /** For a variant: what an instance sets that the component no longer has. */
  problem: optional(Schema.String),
});
export type BrokenWire = typeof BrokenWire.Type;

export const Library = defineService("library", {
  files: Schema.Struct({
    files: Schema.Array(FileSummary),
    assets: Schema.String,
    trash: Schema.Array(DeletedSummary),
  }),
  file: { input: { file: id }, state: Schema.NullOr(OpenFile) },
  /** One screen of a file to look at (its first without `screen`), not to change. */
  still: { input: { file: id, screen: optional(id) }, state: Schema.NullOr(StillFile) },
  /** A file once, its design whole as JSON text. */
  open: {
    input: { file: id },
    output: Schema.Struct({ ...OpenFile.fields, doc: Schema.String }),
    errors: [FileGone],
  },
  /** `patch` holds the parts that differ from the design at `base`. */
  save: {
    input: { file: id, base: rev, patch: Parts, note: optional(note) },
    output: Schema.Struct({ rev }),
    errors: [FileGone, FileChanged, EditRejected, StoreFailed],
  },
  rename: { input: { file: id, title }, errors: [FileGone, StoreFailed] },
  copy: { input: { file: id }, output: Schema.Struct({ id }), errors: [FileGone, StoreFailed] },
  archive: { input: { file: id, archived: Schema.Boolean }, errors: [FileGone, StoreFailed] },
  /** Moves a file to Deleted; `restoreFile` brings it back. */
  remove: { input: { file: id }, errors: [FileGone, DeleteMoved, StoreFailed] },
  restoreFile: { input: { file: id }, errors: [FileGone, StoreFailed] },
  /** Deletes a file in Deleted for good, after a safety copy; the window asks first. */
  purge: { input: { file: id }, errors: [FileGone, StoreFailed], timeout: "1 minute" },
  /** Save a copy…: the file whole as a .screens archive, where the person chose. */
  exportFile: {
    input: { file: id, path: exportPath },
    output: Schema.Struct({ path: Schema.String, bytes: Schema.Int }),
    errors: [FileGone, ExportRefused, ExportFailed, StoreFailed],
    timeout: carryTime,
  },
  /** Open a copy…: a .screens archive the person picked, as a new file. */
  importFile: {
    input: { path: exportPath },
    output: Schema.Struct({ id, title }),
    errors: [ImportRefused, StoreFailed],
    timeout: carryTime,
  },
  safetyCopies: {
    output: Schema.Struct({ copies: Schema.Array(SafetyCopy) }),
    errors: [StoreFailed],
  },
  /** Brings one file back out of a safety copy, as a new file. */
  restoreCopy: {
    input: { copy: Schema.String.check(Schema.isMaxCodePoints(120)), file: id },
    output: Schema.Struct({ id, title }),
    errors: [CopyGone, ImportRefused, StoreFailed],
    timeout: carryTime,
  },
  versions: {
    input: { file: id, offset: Schema.Int },
    output: Schema.Struct({ versions: Schema.Array(VersionWire), more: Schema.Boolean }),
    errors: [FileGone],
  },
  /**
   * A saved Version, in parts. `over` is a revision the window holds: when the backend still has
   * it, only the parts unlike it are sent, and the answer names it. One whose texts would be too
   * large to send comes as the plain design, which takes fewer bytes.
   */
  version: {
    input: { file: id, rev, over: optional(rev) },
    output: Schema.Union([Schema.Struct({ parts: Parts, over: optional(rev) }), Schema.Json]),
    errors: [FileGone, VersionGone],
  },
  restore: {
    input: { file: id, rev, base: rev },
    output: Schema.Struct({ rev }),
    errors: [FileGone, VersionGone, FileChanged, StoreFailed],
  },
  keep: {
    input: {
      file: id,
      proposal: id,
      base: rev,
      proposalRev: rev,
      /** Keep even where the person changed the same screens or tokens since. */
      replace: optional(Schema.Boolean),
      /** The picked option's name, when the proposal has options. */
      option: optional(Schema.String.check(Schema.isMaxCodePoints(40))),
      /** Keep only these parts (and what they need); the rest stays waiting. All when absent. */
      parts: optional(partIds),
      /** Clashing parts the person keeps their own version of; they leave the proposal. */
      mine: optional(partIds),
    },
    output: Schema.Struct({ rev }),
    errors: [
      FileGone,
      ProposalGone,
      ProposalChanged,
      ProposalClashes,
      OptionGone,
      FileChanged,
      EditRejected,
      StoreFailed,
    ],
  },
  discard: { input: { file: id, proposal: id }, errors: [FileGone, ProposalGone, StoreFailed] },
  /**
   * The person's answers to a single waiting change, card by card, in one act: kept cards go
   * into the file, dropped cards leave the change, the rest stays waiting, and the agent that
   * offered it is told once what was answered, with each comment.
   */
  answer: {
    input: {
      file: id,
      proposal: id,
      base: rev,
      proposalRev: rev,
      answers: Schema.Array(CardAnswer).check(Schema.isMinLength(1), Schema.isMaxLength(400)),
      /** Keep even where the person changed the same screens or tokens since. */
      replace: optional(Schema.Boolean),
    },
    output: Schema.Struct({
      rev,
      /** The waiting change's own revision once the answer settled; absent when it is gone. */
      waiting: optional(rev),
      /** Whether the agent that offered the change was told; `why` when it was not. */
      told: Schema.Literals(["sent", "failed"]),
      why: optional(Schema.String),
    }),
    errors: [
      FileGone,
      ProposalGone,
      ProposalChanged,
      ProposalClashes,
      FileChanged,
      EditRejected,
      StoreFailed,
    ],
  },
  /** A picture the person pinned, stored by its content; the window adds it to the file. */
  addAsset: {
    input: {
      name: Schema.String.check(Schema.isMaxCodePoints(120)),
      data: Schema.String.check(Schema.isMaxCodePoints(12_000_000)),
    },
    output: Schema.Struct({
      id,
      type: Schema.Literals([
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/gif",
        "image/svg+xml",
        "font/woff2",
      ]),
      w: Schema.Int,
      h: Schema.Int,
      bytes: Schema.Int,
      family: optional(Schema.String),
      style: optional(Schema.Literals(["normal", "italic"])),
      weight: optional(Schema.String),
    }),
    errors: [AssetRefused, StoreFailed],
  },
  /** Link another file as a library at a saved Version; without one, its head (saved first if it isn't). Linking again moves the link. */
  linkLibrary: {
    input: { file: id, base: rev, id: kit, from: id, version: optional(rev) },
    output: Schema.Struct({ rev, version: rev }),
    errors: [FileGone, FileChanged, EditRejected, StoreFailed],
  },
  /** What pulling a linked library's newer saved Version (its newest by default) would do, for Compare. */
  previewLibraryUpdate: {
    input: { file: id, id: kit, version: optional(rev) },
    output: Schema.Struct({
      /** The library Version it would pin. */
      rev,
      note: optional(Schema.String),
      /** Both sides whole, as JSON text. */
      currentDoc: Schema.String,
      updatedDoc: Schema.String,
      /** Screens the update changes, by ID. */
      screens: Schema.Array(Schema.String),
      /** What the file uses that the Version drops; pull refuses unless keepRemoved. */
      broken: Schema.Array(BrokenWire),
      canKeepRemoved: Schema.Boolean,
    }),
    errors: [FileGone, VersionGone, EditRejected],
  },
  pullLibraryUpdate: {
    input: {
      file: id,
      base: rev,
      id: kit,
      version: optional(rev),
      /** Keep what the Version drops as this file's own, so no screen breaks. */
      keepRemoved: optional(Schema.Boolean),
    },
    output: Schema.Struct({ rev, version: rev }),
    errors: [FileGone, FileChanged, VersionGone, EditRejected, StoreFailed],
  },
  /** Unlink a library: "used" (default) copies what the file uses into it; "none" refuses while anything does. */
  unlinkLibrary: {
    input: { file: id, base: rev, id: kit, keep: optional(Schema.Literals(["used", "none"])) },
    output: Schema.Struct({ rev }),
    errors: [FileGone, FileChanged, EditRejected, StoreFailed],
  },
  /** Copy a linked component (`<kit>.<id>`) into the file; its instances here use the copy. */
  detachComponent: {
    input: {
      file: id,
      base: rev,
      component: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(100)),
      as: optional(id),
    },
    output: Schema.Struct({ rev, component: Schema.String }),
    errors: [FileGone, FileChanged, EditRejected, StoreFailed],
  },
  /** The person names the file as it stands as a Version, as `save_version` does for an agent. */
  saveVersion: {
    input: { file: id, note: optional(note) },
    output: Schema.Struct({ rev }),
    errors: [FileGone, StoreFailed],
  },
  // Export: the person picked the place with Matter's save, so nothing more is asked.
  exportPacket: {
    input: { file: id, rev: optional(rev), path: exportPath },
    output: Schema.Struct({ path: Schema.String, bytes: Schema.Int }),
    errors: [FileGone, VersionGone, ExportRefused, ExportFailed],
    timeout: "2 minutes",
  },
  exportStill: {
    input: {
      file: id,
      /** A saved Version; the accepted file otherwise. */
      rev: optional(rev),
      screen: id,
      state: optional(id),
      mode: optional(id),
      scale: stillScale,
      format: stillFormat,
      path: exportPath,
    },
    output: Schema.Struct({ path: Schema.String, size: Schema.String, bytes: Schema.Int }),
    errors: [
      FileGone,
      VersionGone,
      ScreenGone,
      StateGone,
      ExportRefused,
      PictureFailed,
      ExportFailed,
    ],
    timeout: "1 minute",
  },
});

const Op = Schema.Json;
/** The ops most edits need, where an agent writes them, so a small edit needs no kit. */
export const opsWords = [
  "In order; empty when story alone describes your change. The usual ops (? is optional; op names each, as in set; all others and more on these: kit ops):",
  '{"op":"set","screen":"home","state"?,"layers":["title"],"fields":{"text":"Hi","w":null}} (null removes a field)',
  "layer {screen, state?, parent?, at?, node:{id, type, …}} adds, or replaces the layer with that id",
  "remove {screen, state?, layers}",
  "move {screen, state?, layer, parent, at?}",
  "state {screen, id, name}",
  'link {from:{screen, state?, layer?}, to:{screen, state?}|"back"|null, on?:"after"|"event", after?:ms, event?}',
  "unlink {from}",
  'tokens {modes?:["light","dark"], set:{"color.ink":{type:"color", modes:{light:"#111", dark:"#eee"}}}}',
  "link_library {id, from:file}",
].join("\n");
const option = optional(
  Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(40)).annotate({
    description: "Your proposal's option by name.",
  }),
);
const Look = {
  file: fileRef,
  screen: optional(id),
  component: optional(
    id.annotate({ description: "Look at this component alone; state all draws each variant." }),
  ),
  state: optional(id.annotate({ description: "State ID, or all." })),
  mode: optional(id.annotate({ description: "Mode name, or all." })),
  width: optional(
    Schema.Union([
      Schema.Int.check(Schema.isBetween({ minimum: 120, maximum: 4000 })),
      id,
    ]).annotate({ description: "Width in px, a breakpoint name, or all." }),
  ),
  layer: optional(id.annotate({ description: "Crop to this layer." })),
  detail: optional(Schema.Boolean.annotate({ description: "Up to 2×, for small text." })),
  against: optional(
    Schema.Boolean.annotate({
      description:
        "Compare with pinned references (refs by state/mode): verdict, per-layer facts and unexplained diffs. cursor pages facts.",
    }),
  ),
  boxes: optional(
    Schema.Boolean.annotate({
      description: "Each layer's drawn box (x,y w×h), paged; with against, drawn on the reference.",
    }),
  ),
  tolerance: optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8 })).annotate({
      description: "With against: px a layer may be off and still be in place (default 1).",
    }),
  ),
  cursor,
  data: optional(
    id.annotate({ description: "Fill every repeat with this sample (none, one, many, long…)." }),
  ),
  option,
};

export const Design = defineService("design", {
  list: {
    input: {
      query: optional(Schema.String.check(Schema.isMaxCodePoints(120))),
      deleted: optional(
        Schema.Boolean.annotate({ description: "List the files in Deleted instead." }),
      ),
      cursor,
    },
    output: Schema.Json,
    tool: {
      title: "List design files",
      description: "Design files, newest first. Then outline one.",
      read: true,
    },
  },
  create: {
    input: {
      title,
      start: optional(
        starterChoice.annotate({ description: "Token set to start from (neutral default)." }),
      ),
      w: optional(Schema.Int.check(Schema.isBetween({ minimum: 120, maximum: 4000 }))),
      h: optional(Schema.Int.check(Schema.isBetween({ minimum: 120, maximum: 10000 }))),
      from: optional(
        exportPath.annotate({
          description: "Absolute path of a .screens file: open a copy of it, named title.",
        }),
      ),
    },
    output: Schema.Json,
    errors: [StoreFailed, ImportRefused],
    timeout: carryTime,
    tool: {
      title: "Create a design file",
      description: "Start a design file with one blank screen and a token set; then edit it.",
      describes: true,
    },
  },
  file: {
    input: {
      file: id,
      act: Schema.Literals(["rename", "duplicate", "restore"]).annotate({
        description:
          "rename needs title; duplicate makes a copy (title names it); restore brings a file back from Deleted.",
      }),
      title: optional(title.annotate({ description: "The new name, or the copy's." })),
    },
    output: Schema.Json,
    errors: [FileGone, ActRefused, StoreFailed],
    tool: {
      title: "Rename, duplicate or restore a design file",
      description: "Rename or duplicate a design file, or bring one back from Deleted.",
      describes: true,
    },
  },
  delete: {
    input: { file: id },
    output: Schema.Json,
    errors: [FileGone, DeleteMoved, StoreFailed],
    tool: {
      title: "Delete a design file",
      description: "Move a design file to Deleted, once the person confirms.",
      asks: true,
    },
  },
  outline: {
    input: {
      file: fileRef,
      page: optional(id),
      find: optional(
        Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(120)).annotate({
          description: "Words, a {token}, a component or a picture ID: every layer that uses it.",
        }),
      ),
      versions: optional(
        Schema.Boolean.annotate({
          description: "List the saved Versions instead, newest first; restore op brings one back.",
        }),
      ),
      components: optional(
        Schema.Boolean.annotate({
          description: "Every component, linked ones too, not pages; find narrows by name.",
        }),
      ),
      cursor,
    },
    output: Schema.Json,
    errors: [FileGone],
    tool: {
      title: "Outline a design file",
      description:
        "Pages, screens, states, links, modes and breakpoints by ID; or find every use of words, a token, a component or a picture. Read before editing.",
      read: true,
    },
  },
  read: {
    input: {
      file: fileRef,
      screen: optional(id),
      component: optional(id.annotate({ description: "Read this component instead of a screen." })),
      motion: optional(
        id.annotate({ description: "Read this motion's params, bound tokens and code size." }),
      ),
      source: optional(
        Schema.Boolean.annotate({ description: "With motion: include its source code." }),
      ),
      state: optional(id),
      layer: optional(Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200))),
      depth: optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 }))),
      expand: optional(Schema.Boolean.annotate({ description: "Draw instances as layers." })),
      width: optional(
        Schema.Int.check(Schema.isBetween({ minimum: 120, maximum: 4000 })).annotate({
          description: "Read the tree as drawn this wide (breakpoint changes applied).",
        }),
      ),
      brief: optional(Schema.Boolean.annotate({ description: "Read the goals, tone, decisions." })),
      spec: optional(
        Schema.Boolean.annotate({
          description:
            "For one layer (root if none): each value's token chain per mode, its source, CSS.",
        }),
      ),
      option,
      cursor,
    },
    output: Schema.Json,
    errors: [FileGone, ScreenGone, StateGone, ComponentGone, MotionGone, OptionGone, LayerGone],
    tool: {
      title: "Read a screen",
      description:
        "One screen's layer tree (or a subtree), its states and links, and the revision; a component; a motion; or the brief.",
      read: true,
    },
  },
  kit: {
    input: {
      topic: optional(
        Schema.Literals([
          "fields",
          "ops",
          "components",
          "motions",
          "icons",
          "fonts",
          "parts",
          "starters",
        ]),
      ),
      query: optional(Schema.String.check(Schema.isMaxCodePoints(240))),
    },
    output: Schema.Json,
    tool: {
      title: "Read the design kit",
      description:
        "Layer fields, every edit op, components, motions, icon search, fonts, ready parts or starter token sets; query narrows. No topic lists them.",
      read: true,
    },
  },
  tokens: {
    input: {
      file: id,
      query: optional(Schema.String.check(Schema.isMaxCodePoints(80))),
      unchanged: optional(
        Schema.Boolean.annotate({ description: "Also list tokens equal to their library's." }),
      ),
      cursor,
    },
    output: Schema.Json,
    errors: [FileGone],
    tool: {
      title: "Read design tokens",
      description: "The file's tokens with their value in each mode and how often each is used.",
      read: true,
    },
  },
  edit: {
    input: {
      file: fileRef,
      ops: Schema.Array(Op).check(Schema.isMaxLength(400)).annotate({ description: opsWords }),
      note: optional(note.annotate({ description: "What changed, in a few words." })),
      base: optional(
        rev.annotate({
          description:
            "Revision you read; if it moved, clean changes merge and conflicts wait as a proposal.",
        }),
      ),
      option: optional(
        Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(40)).annotate({
          description:
            'Write into this named option ("B · Bold"); a new name starts from the accepted design. 2–3 options to offer directions.',
        }),
      ),
      boundary: optional(
        Schema.Array(id).check(Schema.isMaxLength(40)).annotate({
          description: "Layer, screen or token names this option leaves as they are; checked.",
        }),
      ),
      story: optional(
        Schema.Array(StoryLine).check(Schema.isMinLength(1), Schema.isMaxLength(40)).annotate({
          description:
            "Offer this as one waiting change. Per changed screen or component: title, what changed; look, what to look at (one sentence, under 100 characters); state, mode, layer frame its picture. A later line for the same one replaces it.",
        }),
      ),
    },
    output: Schema.Json,
    errors: [
      FileGone,
      EditRejected,
      FileChanged,
      OptionGone,
      ChangeNotYours,
      ProposalGone,
      StoreFailed,
    ],
    timeout: "1 minute",
    tool: {
      title: "Edit a design",
      description:
        "Apply a checked batch of ops (screens, layers, states, links, tokens, pictures). All or nothing. With story, it waits as one change the person judges card by card.",
      describes: true,
    },
  },
  look: {
    input: Look,
    output: Schema.Json,
    errors: [FileGone, ScreenGone, StateGone, ComponentGone, OptionGone, WidthGone, PictureFailed],
    timeout: "1 minute",
    tool: {
      title: "Look at a design",
      description:
        "A picture of a screen or a component, or a grid of its states, modes and widths, with measured problems. Look before calling work done.",
      read: true,
    },
  },
  try: {
    input: {
      file: id,
      from: optional(id.annotate({ description: "Screen to start from." })),
      kind: optional(
        Schema.Literals(findingKinds).annotate({ description: "List every finding of this kind." }),
      ),
      cursor,
      option,
    },
    output: Schema.Json,
    errors: [FileGone, ScreenGone, OptionGone],
    tool: {
      title: "Try a design",
      description:
        "Walk every route, run the person's checks and find contrast, touch, raw colour and unlinked-button problems over every state and mode. Counts and examples first.",
      read: true,
    },
  },

  // Journeys replayed as tests.
  replay: {
    input: {
      file: id,
      journey: optional(id.annotate({ description: "Journey ID or name; none lists them." })),
      picture: optional(Schema.Boolean.annotate({ description: "Attach the failing step." })),
      option,
    },
    output: Schema.Json,
    errors: [FileGone, JourneyGone, OptionGone, PictureFailed],
    timeout: "1 minute",
    tool: {
      title: "Replay a journey",
      description:
        "Journeys recorded in Try it, by name; replay one to see it pass or the first failing step, expected vs seen.",
      read: true,
    },
  },

  show: {
    input: { file: id, screen: optional(id), state: optional(id) },
    output: Schema.Json,
    errors: [FileGone, ScreenGone, StateGone],
    tool: {
      title: "Show a design",
      description:
        "Attach a playable card of the file at a screen and state. Look shows you the picture.",
      read: true,
    },
  },

  saveVersion: {
    input: { file: id, note },
    output: Schema.Json,
    errors: [FileGone, StoreFailed],
    tool: {
      title: "Save a version",
      description: "Name the current state of your work as a Version the person can return to.",
      describes: true,
    },
  },

  export: {
    input: {
      file: id,
      kind: Schema.Literals(["packet", "still", "file"]).annotate({
        description:
          "packet: a folder with the app, tokens, assets and spec. still: one picture. file: the whole design file (.screens) for another Matter.",
      }),
      version: optional(
        rev.annotate({ description: "A saved Version; the accepted file otherwise." }),
      ),
      screen: optional(id.annotate({ description: "Still: the screen (start screen otherwise)." })),
      state: optional(id),
      mode: optional(id),
      scale: optional(stillScale.annotate({ description: "Still: 1 or 2 (default)." })),
      format: optional(stillFormat.annotate({ description: "Still: png (default) or webp." })),
      to: optional(
        exportPath.annotate({
          description: "Absolute path of the new folder or file; Downloads otherwise.",
        }),
      ),
    },
    output: Schema.Json,
    errors: [
      FileGone,
      ScreenGone,
      StateGone,
      VersionGone,
      ExportRefused,
      PictureFailed,
      ExportFailed,
      StoreFailed,
    ],
    timeout: carryTime,
    // Allowed once in Settings; each export still shows its place, format and size first.
    permission: "export",
    tool: {
      title: "Export a design",
      description:
        "Save a code packet (React and CSS app, web, Android and iOS tokens, assets, spec) or a PNG or WebP still, once the person confirms.",
      asks: true,
      outside: true,
    },
  },
});

// ── Notes: comments pinned on a design, a shared review, and the agent's feedback tool ──
const noteNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));
const noteNumbers = Schema.Array(noteNumber).check(Schema.isMinLength(1), Schema.isMaxLength(100));
const noteWords = Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(2000));
const px = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 20_000 }));

export const NotesLive = Schema.Struct({
  /** The file's notes as JSON text (Note[], src/model/comments.ts). */
  notes: Schema.String,
  /** The Version shared for review, while one is. */
  review: Schema.NullOr(Schema.Struct({ rev, at: Schema.Finite })),
});
export type NotesLive = typeof NotesLive.Type;

export const Notes = defineService("notes", {
  file: { input: { file: id }, state: NotesLive },
  pin: {
    input: {
      file: id,
      words: noteWords,
      screen: id,
      state: optional(id),
      mode: id,
      width: optional(Schema.Int.check(Schema.isBetween({ minimum: 120, maximum: 4000 }))),
      step: optional(
        Schema.Array(Schema.Struct({ screen: id, state: optional(id) })).check(
          Schema.isMaxLength(200),
        ),
      ),
      version: rev,
      from: Schema.Literals(["board", "play", "card", "review"]),
      layer: optional(Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200))),
      box: Schema.Struct({ x: px, y: px, w: px, h: px }),
    },
    output: Schema.Struct({ n: Schema.Int }),
    errors: [FileGone, ScreenGone, StoreFailed],
  },
  reply: {
    input: { file: id, note: noteNumber, words: noteWords },
    errors: [FileGone, NoteGone, StoreFailed],
  },
  resolve: {
    input: { file: id, note: noteNumber, resolved: Schema.Boolean },
    errors: [FileGone, NoteGone, StoreFailed],
  },
  remove: {
    input: { file: id, note: noteNumber },
    errors: [FileGone, NoteGone, NoteNotYours, StoreFailed],
  },
  /** Pin the file as it stands as a Version others review: Try it and notes, no editing. */
  share: {
    input: {
      file: id,
      /** Pin this saved Version (the newest kept one); the file as it stands otherwise. */
      rev: optional(rev),
    },
    output: Schema.Struct({ rev }),
    errors: [FileGone, VersionGone, StoreFailed],
  },
  /** Undo or Redo of a Keep: reopen, or resolve again, the notes the kept proposal fixed. */
  kept: {
    input: { file: id, proposal: id, kept: Schema.Boolean },
    errors: [FileGone, StoreFailed],
  },
  unshare: { input: { file: id }, errors: [FileGone, StoreFailed] },
});

export const Feedback = defineService("feedback", {
  feedback: {
    input: {
      file: fileRef,
      show: optional(
        Schema.Literals(["open", "resolved", "all"]).annotate({ description: "open by default." }),
      ),
      note: optional(noteNumber.annotate({ description: "Read one note in full." })),
      picture: optional(noteNumber.annotate({ description: "Attach this note's crop." })),
      reply: optional(
        Schema.Struct({
          note: noteNumber,
          text: noteWords,
          fix: optional(
            Schema.Boolean.annotate({
              description:
                "When you have a waiting proposal, links it as the fix (Keep resolves the note); after a direct edit, use resolve instead.",
            }),
          ),
        }),
      ),
      resolve: optional(Schema.Union([noteNumber, noteNumbers])),
      reopen: optional(noteNumber),
      cursor,
    },
    output: Schema.Json,
    errors: [FileGone, NoteGone, StoreFailed],
    tool: {
      title: "Read and answer feedback",
      description:
        "The person's notes on a file, open first: words, where, layer or region, replies. Reply (fix: your proposal fixes it), resolve or reopen one.",
      describes: true,
    },
  },
});

export const Capture = defineService("capture", {
  pending: Schema.Struct({ job: optional(Schema.String) }),
  done: {
    input: {
      id: Schema.String,
      png: optional(Schema.String.check(Schema.isMaxCodePoints(8_000_000))),
      report: optional(Schema.Json),
      failed: optional(Schema.String.check(Schema.isMaxCodePoints(300))),
    },
    output: Schema.Void,
  },
});

export { views };

/** Window commands, bound to keys through Matter's Shortcuts. */
export const commands = defineCommands({
  // Matter's own Mod+F (find in a conversation) wins a clash today, so Mod+Shift+F leads.
  find: { title: "Find and replace", keys: ["Mod+Shift+F", "Mod+F"], inFields: true },
});
