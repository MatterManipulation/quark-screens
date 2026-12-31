import { CodedError } from "@matter/sdk";
import * as Schema from "effect/Schema";

const optional = Schema.optionalKey;

// Failures an agent or the window can act on.
export class FileGone extends CodedError<FileGone>()("SCREENS_FILE_GONE", {
  /** The title of the file in Deleted that was named, when it is there. */
  fields: { deleted: optional(Schema.String) },
  message: ({ deleted }) =>
    deleted === undefined ? "That isn't one design file." : `${deleted} is in Deleted.`,
  agentGuidance: ({ deleted }) =>
    deleted === undefined
      ? "Call list and use a file ID from it."
      : "file with act restore brings it back.",
}) {}
export class ScreenGone extends CodedError<ScreenGone>()("SCREENS_SCREEN_GONE", {
  fields: { screen: Schema.String },
  message: ({ screen }) => `There's no screen ${screen} in this file.`,
  agentGuidance: "Call outline for the screen IDs.",
}) {}
export class ComponentGone extends CodedError<ComponentGone>()("SCREENS_COMPONENT_GONE", {
  fields: { component: Schema.String },
  message: ({ component }) => `There's no component ${component} in this file.`,
  agentGuidance: "Call outline for the component IDs.",
}) {}
export class MotionGone extends CodedError<MotionGone>()("SCREENS_MOTION_GONE", {
  fields: { motion: Schema.String },
  message: ({ motion }) => `There's no motion ${motion} in this file.`,
  agentGuidance: "Call outline for the motion IDs.",
}) {}
export class StateGone extends CodedError<StateGone>()("SCREENS_STATE_GONE", {
  fields: { state: Schema.String },
  message: ({ state }) => `There's no state ${state} on this screen.`,
  agentGuidance: "Call outline for each screen's state IDs.",
}) {}
export class LayerGone extends CodedError<LayerGone>()("SCREENS_LAYER_GONE", {
  fields: { layer: Schema.String },
  message: ({ layer }) => `There's no layer ${layer} on this screen.`,
  agentGuidance: "Read the screen without spec for its layer IDs.",
}) {}
export class WidthGone extends CodedError<WidthGone>()("SCREENS_WIDTH_GONE", {
  fields: { width: Schema.String },
  message: ({ width }) => `There's no breakpoint ${width} in this file.`,
  agentGuidance: "Give a width in px, a breakpoint from outline, or all.",
}) {}
export class EditRejected extends CodedError<EditRejected>()("SCREENS_EDIT_REJECTED", {
  fields: { step: Schema.Int, problems: Schema.String },
  message: ({ step, problems }) => `Nothing changed. Step ${step}: ${problems}`,
  agentGuidance:
    "Fix that step and send the whole batch again. Field and op formats: kit fields or kit ops, with query.",
}) {}
export class FileChanged extends CodedError<FileChanged>()("SCREENS_FILE_CHANGED", {
  fields: { rev: Schema.Int },
  message: "This file changed since you read it.",
  guidance: "Open the latest to keep working.",
  agentGuidance: "Read it again (outline or read) and redo the edit on the current revision.",
}) {}
export class PictureFailed extends CodedError<PictureFailed>()("SCREENS_PICTURE_FAILED", {
  fields: { reason: Schema.String },
  message: ({ reason }) => `Screens couldn't draw that picture: ${reason}`,
  guidance: "Try again; if it keeps failing, restart Screens.",
  agentGuidance: "Fix what the reason names, or ask for fewer cases, then look again.",
}) {}
export class StoreFailed extends CodedError<StoreFailed>()("SCREENS_STORE_FAILED", {
  fields: { cause: Schema.Defect() },
  message: "Screens couldn't save that.",
  guidance: "Check the disk has room and try again.",
}) {}
export class ProposalGone extends CodedError<ProposalGone>()("SCREENS_PROPOSAL_GONE", {
  message: "That proposal was already kept or discarded.",
}) {}
export class ProposalChanged extends CodedError<ProposalChanged>()("SCREENS_PROPOSAL_CHANGED", {
  fields: { rev: Schema.Int },
  message: "The agent changed this proposal since you looked. Look again, then Keep.",
}) {}
export class ProposalClashes extends CodedError<ProposalClashes>()("SCREENS_PROPOSAL_CLASHES", {
  /** `parts` names the same clashes by part ID, so the window can set both values side by side. */
  fields: { names: Schema.Array(Schema.String), parts: optional(Schema.Array(Schema.String)) },
  message: ({ names }) =>
    `Keep would replace your own changes to ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}.`,
}) {}
export class OptionGone extends CodedError<OptionGone>()("SCREENS_OPTION_GONE", {
  fields: { option: Schema.String, options: Schema.Array(Schema.String) },
  message: ({ option, options }) =>
    options.length
      ? `There's no option ${option}; the options are ${options.join(", ")}.`
      : `There's no option ${option}: nothing is waiting with options.`,
  agentGuidance: "Use one of those names, or edit with a new option name to start one.",
}) {}
export class AssetRefused extends CodedError<AssetRefused>()("SCREENS_ASSET_REFUSED", {
  fields: { reason: Schema.String },
  message: ({ reason }) => reason,
}) {}
export class VersionGone extends CodedError<VersionGone>()("SCREENS_VERSION_GONE", {
  message: "That Version isn't kept any more.",
  agentGuidance: "Call outline with versions: true for the Versions kept.",
}) {}

// Export (packet and stills).
export class ExportRefused extends CodedError<ExportRefused>()("SCREENS_EXPORT_REFUSED", {
  fields: { reason: Schema.String },
  message: ({ reason }) => reason,
  agentGuidance: "Fix the path as it says, then export again.",
}) {}
export class ExportFailed extends CodedError<ExportFailed>()("SCREENS_EXPORT_FAILED", {
  fields: { reason: Schema.String },
  message: ({ reason }) => `Screens couldn't save the export: ${reason}`,
  guidance: "Check the folder has room and that you may write there, then try again.",
}) {}

// Portable files (.screens), Deleted and safety copies.
export class ImportRefused extends CodedError<ImportRefused>()("SCREENS_IMPORT_REFUSED", {
  fields: { reason: Schema.String },
  message: ({ reason }) => `Nothing was added. ${reason}`,
  agentGuidance: "Give the absolute path of a .screens file Screens saved; nothing changed.",
}) {}
export class CopyGone extends CodedError<CopyGone>()("SCREENS_COPY_GONE", {
  message: "That safety copy isn't kept any more.",
  guidance: "Pick another copy.",
}) {}
export class JourneyGone extends CodedError<JourneyGone>()("SCREENS_JOURNEY_GONE", {
  fields: { journey: Schema.String },
  message: ({ journey }) => `There's no journey ${journey} in this file.`,
  agentGuidance: "Call replay without a journey for their names.",
}) {}
export class NoteGone extends CodedError<NoteGone>()("SCREENS_NOTE_GONE", {
  fields: { note: Schema.Int },
  message: ({ note }) => `There's no note ${note} in this file.`,
  agentGuidance: "Call feedback for the note numbers.",
}) {}
export class NoteNotYours extends CodedError<NoteNotYours>()("SCREENS_NOTE_NOT_YOURS", {
  message: "Only notes you wrote can be deleted.",
}) {}

// Acts on a whole file, and taking back a waiting change.
export class ActRefused extends CodedError<ActRefused>()("SCREENS_ACT_REFUSED", {
  fields: { reason: Schema.String },
  message: ({ reason }) => `Nothing changed. ${reason}`,
}) {}
export class ChangeNotYours extends CodedError<ChangeNotYours>()("SCREENS_CHANGE_NOT_YOURS", {
  fields: { by: Schema.String },
  message: ({ by }) => `The change waiting on this file is ${by}'s; only ${by} can take it back.`,
  agentGuidance: "Leave it to them, or ask the person to Keep or Discard it.",
}) {}
export class DeleteMoved extends CodedError<DeleteMoved>()("SCREENS_DELETE_MOVED", {
  fields: { title: Schema.String },
  message: ({ title }) => `${title} changed while you were asked. Nothing was deleted; ask again.`,
}) {}
