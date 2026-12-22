import { defineViews } from "@matter/sdk/window";
import * as Schema from "effect/Schema";

export const views = defineViews({
  main: {
    title: "Screens",
    oneWindow: true,
    params: Schema.Struct({
      /** A design gluon ID: file, file/screen or file/screen/state. */
      at: Schema.optionalKey(Schema.String),
      play: Schema.optionalKey(Schema.Boolean),
      /** Open straight into the review deck for the waiting change. */
      review: Schema.optionalKey(Schema.Boolean),
      /** Card ID to focus when opening the review deck. */
      card: Schema.optionalKey(Schema.String),
    }),
  },
  design: { title: "Design", gluon: { place: "main", param: "at" } },
  /** A file's shared review: its pinned Version to play and comment on, nothing to edit. */
  review: {
    title: "Review",
    params: Schema.Struct({ at: Schema.String }),
  },
});
