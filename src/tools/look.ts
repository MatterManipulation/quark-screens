import { Call, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { tryAnswer } from "../answers-try.js";
import { sniff } from "../assets.js";
import { journeyIn, journeyList, replayAnswer } from "../journeys.js";
import { lookCases, lookPlan, maxCases } from "../look.js";
import { factsPage, firstPage } from "../look-pages.js";
import { withSample } from "../model/data.js";
import { screenById } from "../model/edit.js";
import { replay } from "../model/journeys.js";
import {
  ComponentGone,
  type Design,
  JourneyGone,
  ScreenGone,
  StateGone,
  WidthGone,
} from "../service.js";
import type { Core } from "./core.js";
import { authorOf, type InputOf, json } from "./shared.js";

type DesignIn<K extends keyof Handlers<typeof Design>> = InputOf<Handlers<typeof Design>, K>;

/** How an agent checks its work: a picture (look), the routes (try), a journey (replay). */
export function designLook(core: Core) {
  const { db, pictures, resolve, optionView } = core;
  return {
    look: Effect.fn(function* ({
      file,
      data,
      option,
      boxes,
      tolerance,
      cursor,
      ...input
    }: DesignIn<"look">) {
      const entry = yield* resolve(file);
      const seen = yield* optionView(entry, authorOf((yield* Call).agent), option);
      const view = { ...seen, doc: data ? withSample(seen.doc, data) : seen.doc };
      const plan = lookPlan(view.doc, input);
      if (plan.gone === "screen") return yield* new ScreenGone({ screen: plan.name });
      if (plan.gone === "state") return yield* new StateGone({ state: plan.name });
      if (plan.gone === "component") return yield* new ComponentGone({ component: plan.name });
      if (plan.gone === "width") return yield* new WidthGone({ width: plan.name });
      const shown = plan.component ? undefined : screenById(view.doc, plan.cases[0]?.screen ?? "");
      const pinned = Boolean(shown?.ref || Object.keys(shown?.refs ?? {}).length);
      if (cursor !== undefined && !input.against)
        return { facts: "cursor pages facts against a reference: add against: true." };
      const drawn = yield* pictures.draw({
        file: plan.file,
        cases: plan.cases,
        ...(plan.layer && { layer: plan.layer }),
        ...(boxes && input.against && { boxes: true }),
        ...(tolerance !== undefined && { tolerance }),
        assets: db.assetsDir,
      });
      // A later page is words alone: the picture and the verdicts came with the first.
      if (cursor !== undefined && input.against) {
        const page = factsPage(drawn.report, cursor);
        return page
          ? { facts: page }
          : { facts: "No case has a reference picture to measure against." };
      }
      const mimeType = sniff(drawn.png)?.type === "image/webp" ? "image/webp" : "image/png";
      yield* Call.attach({ image: drawn.png, mimeType });
      const clean = !(drawn.report.cases ?? []).some((item) => item.problems?.length);
      const first = firstPage(drawn.report);
      const report = first.page;
      return {
        ...report,
        cases: lookCases(report, plan.component),
        ...(first.left > 0 && {
          facts: `${first.left} more facts (every layer, worst first); look again with the same arguments and cursor ${first.cursor}.`,
          cursor: first.cursor,
        }),
        ...(clean && { problems: "none measured" }),
        ...(!input.against &&
          shown && {
            compared: pinned
              ? "not compared: add against: true to set it beside its pinned pictures"
              : "not compared: no reference picture pinned",
          }),
        ...(boxes &&
          !input.against && {
            boxes: "Boxes are drawn over a reference: add against: true.",
          }),
        ...(boxes &&
          input.against &&
          plan.cases.length > 1 && {
            boxes: "The boxes are drawn when look shows one state in one mode.",
          }),
        ...(plan.unmatched.length > 0 && {
          against: `No reference picture for ${plan.unmatched.slice(0, 6).join(", ")}; add one with an asset op and the screen's refs.`,
        }),
        ...(data &&
          view.doc === seen.doc && {
            data: `No data set has a sample ${data}; outline lists each set's samples.`,
          }),
        ...(plan.cut && {
          more: `Showing the first ${maxCases} cases; ask for one state, mode or width at a time.`,
        }),
      };
    }),
    try: Effect.fn(function* ({ file, from, cursor, option, kind }: DesignIn<"try">) {
      const entry = yield* resolve(file);
      const { doc } = yield* optionView(entry, authorOf((yield* Call).agent), option);
      if (from && !screenById(doc, from)) return yield* new ScreenGone({ screen: from });
      return json(tryAnswer(doc, from ? { screen: from } : undefined, cursor, kind));
    }),
    // Replay a journey in the model; a picture of the failing step on request.
    replay: Effect.fn(function* ({ file, journey, picture, option }: DesignIn<"replay">) {
      const entry = yield* resolve(file);
      const { doc } = yield* optionView(entry, authorOf((yield* Call).agent), option);
      if (journey === undefined) return json(journeyList(doc));
      const found = journeyIn(doc, journey);
      if (!found) return yield* new JourneyGone({ journey });
      const answer = replayAnswer(doc, found, picture === true);
      if (picture !== true || !("failed" in answer)) return json(answer);
      const where = replay(doc, found);
      const at = where.passed ? found.from : where.where;
      const plan = lookPlan(doc, { screen: at.screen, state: at.state ?? "default" });
      if (plan.gone) return json(answer);
      const drawn = yield* pictures.draw({
        file: plan.file,
        cases: plan.cases.slice(0, 1),
        assets: db.assetsDir,
      });
      const mimeType = sniff(drawn.png)?.type === "image/webp" ? "image/webp" : "image/png";
      yield* Call.attach({ image: drawn.png, mimeType });
      return json(answer);
    }),
  };
}
