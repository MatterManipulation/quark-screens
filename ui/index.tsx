import "./art/art.css";
import "./deck/deck.css";
import "./editor/comments/comments.css";
import "./editor/editor.css";
import "./held/held.css";
import "./play/play.css";
import "./review/review.css";
import "./phone/phone.css";
import { defineUi } from "@matter/sdk/window";
import { CaptureController } from "./art/capture.js";
import { EditorPlace } from "./editor/Editor.js";
import { HeldDesign } from "./held/Held.js";
import { ReviewPlace } from "./review/Review.js";
import { views } from "./views.js";

export default defineUi({
  views,
  Controller: CaptureController,
  components: {
    main: EditorPlace,
    design: HeldDesign,
    review: ReviewPlace,
  },
});
