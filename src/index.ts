import { defineQuark, implement, Poller } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { Capture, commands, Design, Feedback, Library, Notes } from "./service.js";
import { makeCarry } from "./tools/carry.js";
import { makeCore } from "./tools/core.js";
import { designEdit, editDescribe } from "./tools/edit.js";
import { designExport, libraryExports } from "./tools/export.js";
import { feedbackDescribe, feedbackTools } from "./tools/feedback.js";
import { designFileActs, fileDescribe } from "./tools/file-acts.js";
import { createDescribe, designFiles, libraryFiles } from "./tools/files.js";
import { libraryKeep } from "./tools/keep.js";
import { libraryLinks } from "./tools/libraries.js";
import { designLook } from "./tools/look.js";
import { designRead } from "./tools/read.js";
import { DesignGluon, designShow, gluonTools } from "./tools/show.js";
import { libraryTrash, safetyCheck } from "./tools/trash.js";
import { designVersions, libraryVersions, saveVersionDescribe } from "./tools/versions.js";

export { gluonId, parseGluon } from "./tools/shared.js";

export default defineQuark({
  services: [Library, Design, Capture, DesignGluon, Notes, Feedback],
  commands,
  start: Effect.gen(function* () {
    const core = yield* makeCore;
    const { notes, pictures } = core;
    const carry = makeCarry(core);
    // One set of the window's file acts, which the agent's file and delete tools call too.
    const windowActs = { files: libraryFiles(core), trash: libraryTrash(core, carry) };
    const windowKeep = libraryKeep(core);
    // Safety copies of the whole store while Screens runs, seen or not (src/archive/safety.ts).
    yield* Effect.asVoid(Poller.every("1 hour", safetyCheck(core, carry), { unseen: true }));
    return [
      implement(Library, {
        files: core.files,
        ...windowActs.files,
        ...windowActs.trash,
        ...libraryVersions(core),
        ...windowKeep,
        ...libraryExports(core),
        ...libraryLinks(core),
      }),
      implement(
        Design,
        {
          ...designFiles(core, carry),
          ...designFileActs(core, windowActs),
          ...designRead(core),
          ...designEdit(core, windowKeep.discard),
          ...designLook(core),
          ...designShow(core),
          ...designVersions(core),
          ...designExport(core, carry),
        },
        {
          describe: {
            create: createDescribe,
            file: fileDescribe(core),
            edit: editDescribe(core),
            saveVersion: saveVersionDescribe(core),
          },
        },
      ),
      implement(Capture, { pending: pictures.pending, done: pictures.done }),
      implement(Notes, {
        file: notes.live,
        pin: notes.pin,
        reply: notes.reply,
        resolve: notes.resolve,
        remove: notes.remove,
        share: notes.share,
        unshare: notes.unshare,
        kept: notes.keptAgain,
      }),
      implement(Feedback, feedbackTools(core), { describe: { feedback: feedbackDescribe(core) } }),
      implement(DesignGluon, gluonTools(core)),
    ];
  }),
});
