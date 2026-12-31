import { Call, type Handlers } from "@matter/sdk/backend";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { answerBudget, pageNote, sizeOf } from "../answer-budget.js";
import { tryAnswer } from "../answers-try.js";
import { sniff } from "../assets.js";
import { journeyIn, journeyList, replayAnswer } from "../journeys.js";
import {
  changedPlan,
  componentBoxes,
  lookCases,
  lookPlan,
  lookWords,
  maxCases,
  nextScreens,
  smallNote,
  type Touched,
} from "../look.js";
import { boxesPage, factsPage, firstPage } from "../look-pages.js";
import { withSample } from "../model/data.js";
import { screenById } from "../model/edit.js";
import { replay } from "../model/journeys.js";
import type { DesignFile } from "../model/types.js";
import type { PictureReport } from "../pictures.js";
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

/** Default look picture budget: 1× for whole screens and grids, up to 2× for a layer crop. */
const lookMaxPixels = 1_600_000;
const factCacheMs = 2 * 60_000;
const factCacheMax = 12;

type CachedReport = { readonly at: number; readonly report: PictureReport };

function missingLayerNote(
  layer: string,
  cases: readonly NonNullable<PictureReport["cases"]>[number][],
): string | undefined {
  const missed = cases.filter((item) => item.uncropped);
  if (missed.length === 0) return undefined;
  if (cases.length === 1) return `Layer ${layer} isn't in this state. Showing the whole screen.`;
  if (missed.length === cases.length)
    return `Layer ${layer} isn't in these states. Showing the whole screen.`;
  const several = new Set(cases.map((item) => item.screen)).size > 1;
  const states = [
    ...new Set(
      missed.map((item) =>
        several ? `${item.screen}${item.state ? `:${item.state}` : ""}` : (item.state ?? "default"),
      ),
    ),
  ];
  return `Layer ${layer} isn't in ${states.slice(0, 6).join(", ")}. Showing the whole screen there.`;
}

function factKey(
  entry: { readonly row?: { readonly id: string; readonly rev: number } },
  proposal: { readonly id: string; readonly rev: number } | undefined,
  args: Record<string, unknown>,
): string | undefined {
  if (!entry.row) return undefined;
  return JSON.stringify([
    entry.row.id,
    entry.row.rev,
    proposal?.id ?? null,
    proposal?.rev ?? null,
    args,
  ]);
}

export const noPicture = "No picture: at its own width no screen draws differently.";

/** Said of screens with pinned references when a look didn't compare them. */
function comparedNote(doc: DesignFile, cases: readonly { readonly screen: string }[]) {
  const pinned = cases.some((item) => {
    const shown = screenById(doc, item.screen);
    return Boolean(shown?.ref || Object.keys(shown?.refs ?? {}).length);
  });
  return pinned
    ? { compared: "not compared: look with against: true sets it beside its pinned pictures" }
    : {};
}
/** Seconds a picture may keep an edit's answer, waiting and drawing: past 30 a call is no longer
 * answered in place, and the edit it reports is already in. */
const editPictureSeconds = 20;

/**
 * The picture an edit's answer carries: what it changed, in every state and mode that shows it.
 * The edit is in by now, so nothing here fails it: a picture that can't be had is said in words.
 */
export const changedLook = ({ db, pictures }: Core) => {
  const drawn = Effect.fn(function* (doc: DesignFile, touched: readonly Touched[], room: number) {
    const plan = changedPlan(doc, touched);
    if (!plan || plan.gone !== undefined) return noPicture;
    const picture = yield* pictures.draw({
      file: plan.file,
      cases: plan.cases,
      maxScale: 1,
      maxPixels: lookMaxPixels,
      assets: db.assetsDir,
    });
    const mimeType = sniff(picture.png)?.type === "image/webp" ? "image/webp" : "image/png";
    yield* Call.attach({ image: picture.png, mimeType });
    return {
      ...lookWords(picture.report, room),
      ...comparedNote(doc, plan.cases),
      ...(Object.keys(doc.breakpoints ?? {}).length > 0 && {
        widths: "each screen's own; look with width: all shows its breakpoints",
      }),
      ...(plan.left && { more: nextScreens(plan, 'state: "all", mode: "all"') }),
    };
  });
  const without = (why: string) =>
    Effect.succeed(`No picture: ${why} The edit is in all the same; look by itself for one.`);
  /** `room`: the bytes left for it in the edit's answer. */
  return (doc: DesignFile, touched: readonly Touched[], room: number) =>
    drawn(doc, touched, room).pipe(
      Effect.timeoutOrElse({
        duration: `${editPictureSeconds} seconds`,
        orElse: () => without(`it took longer than ${editPictureSeconds} seconds.`),
      }),
      Effect.catchTag("SCREENS_PICTURE_FAILED", (failed) => without(failed.reason)),
      Effect.catchDefect(() => without("drawing it failed.")),
    );
};

/** How an agent checks its work: a picture (look), the routes (try), a journey (replay). */
export function designLook(core: Core) {
  const { db, pictures, resolve, optionView } = core;
  const factsCache = new Map<string, CachedReport>();
  const readFacts = (key: string | undefined, now: number): PictureReport | undefined => {
    if (!key) return undefined;
    const hit = factsCache.get(key);
    if (!hit) return undefined;
    if (now - hit.at > factCacheMs) {
      factsCache.delete(key);
      return undefined;
    }
    return hit.report;
  };
  const keepFacts = (key: string | undefined, report: PictureReport, now: number) => {
    if (!key || !(report.cases ?? []).some((item) => item.diff || item.boxes)) return;
    for (const [old, item] of factsCache) if (now - item.at > factCacheMs) factsCache.delete(old);
    factsCache.delete(key);
    factsCache.set(key, { at: now, report });
    while (factsCache.size > factCacheMax) {
      const oldest = factsCache.keys().next().value;
      if (oldest === undefined) break;
      factsCache.delete(oldest);
    }
  };
  return {
    look: Effect.fn(function* ({
      file,
      data,
      option,
      boxes,
      tolerance,
      cursor,
      detail,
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
      // Without a reference, boxes lists each layer's drawn box: a page of words like facts.
      const listing = boxes === true && !input.against;
      const listed = (report: PictureReport) =>
        plan.component ? componentBoxes(report, plan.root) : report;
      if (cursor !== undefined && !input.against && !listing)
        return json({ facts: "cursor pages facts against a reference: add against: true." });
      const budget = detail
        ? {}
        : {
            maxScale: 1,
            ...(input.layer !== undefined && { cropScale: 2 }),
            maxPixels: lookMaxPixels,
          };
      const key =
        input.against || listing
          ? factKey(entry, seen.proposal, {
              screen: input.screen,
              component: input.component,
              state: input.state,
              mode: input.mode,
              width: input.width,
              layer: input.layer,
              tolerance,
              data,
              option,
              listing,
            })
          : undefined;
      // A later page is words alone: serve cached comparison facts for the same rev and args.
      if (cursor !== undefined) {
        const now = yield* Clock.currentTimeMillis;
        const cached = readFacts(key, now);
        const report =
          cached ??
          (yield* pictures.draw({
            file: plan.file,
            cases: plan.cases,
            ...(plan.layer && { layer: plan.layer }),
            ...(tolerance !== undefined && { tolerance }),
            ...(listing && { drawn: true }),
            ...budget,
            assets: db.assetsDir,
          })).report;
        if (!cached) keepFacts(key, report, yield* Clock.currentTimeMillis);
        const rev = entry.row.rev;
        if (listing) return json({ rev, boxes: boxesPage(listed(report), cursor) });
        const page = factsPage(report, cursor);
        return json(
          page
            ? { rev, facts: page }
            : { rev, facts: "No case has a reference picture to measure against." },
        );
      }
      const drawn = yield* pictures.draw({
        file: plan.file,
        cases: plan.cases,
        ...(plan.layer && { layer: plan.layer }),
        ...(boxes && input.against && { boxes: true }),
        ...(tolerance !== undefined && { tolerance }),
        ...(listing && { drawn: true }),
        ...budget,
        assets: db.assetsDir,
      });
      if (key) keepFacts(key, drawn.report, yield* Clock.currentTimeMillis);
      const mimeType = sniff(drawn.png)?.type === "image/webp" ? "image/webp" : "image/png";
      yield* Call.attach({ image: drawn.png, mimeType });
      const clean = !(drawn.report.cases ?? []).some((item) => item.problems?.length);
      const layerNote =
        input.layer !== undefined
          ? missingLayerNote(input.layer, drawn.report.cases ?? [])
          : undefined;
      const first = firstPage(drawn.report);
      const report = first.page;
      const { scale: _scale, ...compared } = report;
      // The revision drawn, as read says it: a file saved between two looks shows in the answer.
      const answer = {
        rev: entry.row.rev,
        ...(input.against || plan.component
          ? { ...compared, ...smallNote(report), cases: lookCases(report, plan.component) }
          : lookWords(drawn.report)),
        ...(layerNote && { layer: layerNote }),
        ...(first.left > 0 && {
          facts: `${first.left} more facts (every layer, worst first); look again with the same arguments and cursor ${first.cursor}.`,
          cursor: first.cursor,
        }),
        ...(clean && { problems: "none measured" }),
        ...(!input.against && !plan.component && comparedNote(view.doc, plan.cases)),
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
          more: plan.left
            ? nextScreens(plan, "the same other inputs")
            : `Showing the first ${maxCases} cases; ask for one state, mode or width at a time.`,
        }),
      };
      if (!listing) return json(answer);
      const room = answerBudget - sizeOf(answer) - pageNote;
      return json({ ...answer, boxes: boxesPage(listed(drawn.report), 0, room) });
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
