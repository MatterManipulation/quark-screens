import type { FieldName, NodeType } from "./fields.js";

/** A token reference such as `{color.text}`, or a plain typed value. */
export type TokenRef = `{${string}}`;
export type Dim = number | TokenRef;
/** A layer's fields from a breakpoint up: `{ desk: { dir: "row" } }`. */
export type AtValue = Readonly<Record<string, Readonly<Record<string, unknown>>>>;
/** One stretch of a text layer's words in its own style; a bare string is words in the layer's own. */
export type Run = {
  readonly text: string;
  readonly weight?: number | TokenRef;
  readonly family?: string;
  readonly size?: Dim;
  /** The words' colour. */
  readonly fill?: string;
  readonly italic?: boolean;
  /** A ground behind the words with a small radius and padding, as a code chip has. */
  readonly chip?: string;
};
export type RunValue = string | Run;
export type ChartSeries = {
  readonly name?: string;
  readonly values: readonly number[];
  readonly color?: string;
};
/** A picture per mode name ({ light: id, dark: id }): a picture layer's `src` that follows the mode. */
export type PictureByMode = Readonly<Record<string, string>>;
export type MotionParamValue = string | number | boolean;
export type MotionParams = Readonly<Record<string, MotionParamValue>>;
export type FieldValue =
  | string
  | number
  | boolean
  | readonly string[]
  | readonly (number | TokenRef)[]
  | readonly ChartSeries[]
  | readonly RunValue[]
  | AtValue
  | PictureByMode
  | MotionParams;

/** A layer: a primitive with flat style fields, or an instance of a component. */
export type Node = {
  readonly id: string;
  readonly type: NodeType;
  readonly children?: readonly Node[];
  /** Instance only: property values, and per-layer overrides keyed by the component's layer IDs. */
  readonly props?: Readonly<Record<string, PropValue>>;
  readonly over?: Readonly<Record<string, Override>>;
} & Readonly<Partial<Record<FieldName, FieldValue>>>;

/** A state stores only how it differs from Default. */
export type NodeDelta = {
  readonly replace?: Node;
  readonly set?: Readonly<Record<string, FieldValue | null>>;
  readonly remove?: readonly string[];
  readonly add?: readonly Node[];
  readonly order?: readonly string[];
  readonly edit?: readonly { readonly id: string; readonly delta: NodeDelta }[];
};

export type ScreenState = {
  readonly id: string;
  readonly name: string;
  readonly delta: NodeDelta;
  /** An intended ending: Try it and checks treat it as a place the journey may stop. */
  readonly ends?: true;
  /** The on-screen keyboard is up: true, or the ID of the field that has focus. */
  readonly keyboard?: true | string;
  /** Which sample of each data set this state shows, over the screen's own picks. */
  readonly data?: Picks;
  /** Another screen (and state) drawn beneath this state, over the screen's own `under`. */
  readonly under?: Destination;
};

/** What whoever pinned a reference declared, so `look` measures it as meant and guesses nothing. */
export type RefNotes = {
  /** Areas [x, y, w, h] in design px that are never compared (a clock, a live feed). */
  readonly ignore?: readonly (readonly [number, number, number, number])[];
  /** Layers that change every time they are drawn (a cursor, an animated picture). */
  readonly changing?: readonly string[];
  /** The ground has moving specks (stars, dust): isolated specks on bare ground are left out. */
  readonly specks?: true;
  /** Screen px per design px the picture was taken at; else its width over the screen's. */
  readonly scale?: number;
};

export type Screen = {
  readonly id: string;
  readonly name: string;
  readonly w: number;
  /** A device height, or "hug" for a page that grows with its content. */
  readonly h: number | "hug";
  readonly x: number;
  readonly y: number;
  readonly root: Node;
  readonly states?: readonly ScreenState[];
  /** A mode this screen always shows (for example a dark-only screen). */
  readonly mode?: string;
  readonly ends?: true;
  /** The person marked it ready to build (Inspect); `read` says so. */
  readonly ready?: true;
  /** The reference picture (asset ID) for the Default state in every mode. */
  readonly ref?: string;
  /** Reference pictures by "state" or "state/mode" ("default/dark", "failed/light"). */
  readonly refs?: Readonly<Record<string, string>>;
  /** What whoever pinned each reference declared about it, keyed as `refs` is. */
  readonly refNotes?: Readonly<Record<string, RefNotes>>;
  /** Every width the board draws this screen at, its own included ([390, 768, 1280]). */
  readonly widths?: readonly number[];
  /** The device's safe areas [top, bottom] in px; phones default to the status bar and home indicator. */
  readonly insets?: readonly [number, number];
  /** Which sample of each data set the screen shows ({ plants: "many" }). */
  readonly data?: Picks;
  /** Another screen (and state) drawn beneath this one at the same size: a sheet over a page. */
  readonly under?: Destination;
};

/** One row of sample data: flat fields a repeated layer binds with {data.name}. */
export type Row = Readonly<Record<string, string | number | boolean>>;
/** A data set's samples by name ("none", "one", "many", "long", "invalid"). */
export type DataSet = Readonly<Record<string, readonly Row[]>>;
/** A sample name per data set. */
export type Picks = Readonly<Record<string, string>>;

/** What a person says the design promises, checked by `try` over every state and mode. */
export type Expect = {
  /** The layer the promise is about; not needed for reachable alone. */
  readonly layer?: string;
  readonly visible?: boolean;
  /** The words it shows, exactly. */
  readonly text?: string;
  /** A press link leads on from it (or from a layer around it). */
  readonly pressable?: boolean;
  /** Set sizes in px (a hugging size is measured by look). */
  readonly minW?: number;
  readonly minH?: number;
  /** Its words against their ground, at least this ratio. */
  readonly contrast?: number;
  /** The scope's step can be reached from the start. */
  readonly reachable?: boolean;
};
export type Check = {
  readonly id: string;
  readonly says: string;
  readonly scope: { readonly screen: string; readonly state?: string };
  readonly expect: Expect;
};

/** What a journey expects to see after the steps before it. */
export type Expectation = {
  readonly screen: string;
  readonly state?: string;
  /** This layer shows (it and every layer around it). */
  readonly layer?: string;
  /** The layer reads these words exactly (a field its typed value). */
  readonly text?: string;
  /** The flow is over: a link to finish was followed. */
  readonly finished?: true;
};

/** One thing a person does in Try it, or what they should see then. */
export type JourneyStep =
  | { readonly press: string }
  /** Words typed into a field, named by what it remembers them as, or its layer ID. */
  | { readonly type: string; readonly into: string }
  | { readonly event: string }
  /** Let the soonest timer go off; it must be set to at most this many ms. */
  | { readonly wait: number }
  | { readonly back: true }
  | { readonly expect: Expectation };

/** A recorded path: where it starts, what the person does, what they should see. */
export type Journey = {
  readonly id: string;
  readonly name: string;
  readonly from: Destination;
  readonly steps: readonly JourneyStep[];
};

export type Page = {
  readonly id: string;
  readonly name: string;
  readonly screens: readonly Screen[];
};

export const tokenTypes = [
  "color",
  "dimension",
  "number",
  "fontFamily",
  "fontWeight",
  "typography",
  "shadow",
] as const;
export type TokenType = (typeof tokenTypes)[number];

export type Typography = {
  readonly family?: string;
  readonly size?: Dim;
  readonly weight?: number | TokenRef;
  readonly leading?: Dim;
  readonly tracking?: Dim;
};
export type TokenValue = string | number | Typography;

export type Token = {
  readonly type: TokenType;
  /** One value for every mode, or a value per mode name. */
  readonly value?: TokenValue;
  readonly modes?: Readonly<Record<string, TokenValue>>;
  readonly note?: string;
};

export type Tokens = {
  /** Mode names; the first is the default. */
  readonly modes: readonly string[];
  readonly set: Readonly<Record<string, Token>>;
};

export const triggers = ["press", "after", "event"] as const;
export type Trigger = (typeof triggers)[number];
export const outcomeKinds = ["success", "failure", "choice"] as const;
export type OutcomeKind = (typeof outcomeKinds)[number];
export const transitions = ["instant", "fade", "push", "sheet", "modal", "pop"] as const;
export type Transition = (typeof transitions)[number];

export type Destination = { readonly screen: string; readonly state?: string };

export type Link = {
  readonly from: { readonly screen: string; readonly state?: string; readonly layer?: string };
  readonly on?: Trigger;
  /** Milliseconds, for `after`. */
  readonly after?: number;
  /** The outside event's name, for `event` ("Code read", "Computer answered"). */
  readonly event?: string;
  readonly label?: string;
  readonly kind?: OutcomeKind;
  /** Motion between screens/states in Try it; omitted picks smart auto default. */
  readonly transition?: Transition;
  /** A screen or state, "back" to the previous step, or null to finish. */
  readonly to: Destination | "back" | null;
};

export type Asset = {
  readonly name: string;
  readonly type:
    | "image/png"
    | "image/jpeg"
    | "image/webp"
    | "image/gif"
    | "image/svg+xml"
    | "font/woff2";
  readonly w: number;
  readonly h: number;
  readonly bytes: number;
  /** The ID the agent chose for it: `src`, `ref` and `refs` may name it in any later batch. */
  readonly alias?: string;
  /** Font family name (for `font/woff2` assets). */
  readonly family?: string;
  /** Font style (for `font/woff2` assets). */
  readonly style?: "normal" | "italic";
  /** Font weight descriptor, e.g. "400" or "100 900" (for `font/woff2` assets). */
  readonly weight?: string;
  /** The linked library (its kit ID) this picture or font came in with. */
  readonly kit?: string;
};

export type MotionParam =
  | { readonly kind: "choice"; readonly options: readonly string[]; readonly default: string }
  | {
      readonly kind: "number";
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly default: number;
    }
  | { readonly kind: "toggle"; readonly default: boolean };

export type Motion = {
  readonly name: string;
  readonly code: string;
  /** Target frames per second (1–60, default 30). */
  readonly fps?: number;
  /** Deterministic timestamp in seconds for stills and resting frames (default 0). */
  readonly stillAt?: number;
  /** Token names resolved for the active mode and passed into state.tokens. */
  readonly tokens?: readonly string[];
  /** Declared parameters passed into state.params with defaults and bounds. */
  readonly params?: Readonly<Record<string, MotionParam>>;
};
export type Motions = Readonly<Record<string, Motion>>;

export type PropValue = string | number | boolean;
/** An instance's own values for one inner layer's fields. */
export type Override = Readonly<Partial<Record<FieldName, FieldValue>>>;

/** A component property: text, icon, toggle and number bind one inner layer, variant options are deltas over the root (or a canvas layer's param), a slot takes the instance's children. */
export type Prop =
  | { readonly kind: "text"; readonly layer: string; readonly default: string }
  | { readonly kind: "icon"; readonly layer: string; readonly default: string }
  | { readonly kind: "toggle"; readonly layer: string; readonly default: boolean }
  | {
      readonly kind: "number";
      readonly layer: string;
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly default: number;
    }
  | {
      readonly kind: "variant";
      readonly layer?: string;
      readonly options: readonly string[];
      readonly default: string;
      readonly deltas?: Readonly<Record<string, NodeDelta>>;
    }
  | { readonly kind: "slot"; readonly layer: string };
export const propKinds = ["text", "icon", "toggle", "number", "variant", "slot"] as const;

export type Component = {
  readonly name: string;
  readonly root: Node;
  readonly props?: Readonly<Record<string, Prop>>;
  readonly kit?: string;
};
export type Components = Readonly<Record<string, Component>>;

/**
 * Another file's tokens and components as of one of its saved Versions, embedded so the file
 * draws without it. Its components are named `<kit>.<id>` here; its tokens share the file's
 * own names, and a local token of the same name wins.
 */
export type LinkedLibrary = {
  /** The library's file ID. */
  readonly file: string;
  readonly title: string;
  /** The saved Version pinned. */
  readonly rev: number;
  readonly note?: string;
  readonly tokens?: Readonly<Record<string, Token>>;
  /** By the library's own IDs; instances inside them name `<kit>.<id>`. */
  readonly components?: Readonly<Record<string, Component>>;
  /** By the library's own IDs; canvas layers inside its components name `<kit>.<id>`. */
  readonly motions?: Readonly<Record<string, Motion>>;
  /** Pictures and fonts it carried into `assets`, by ID. */
  readonly assets?: readonly string[];
};

/** A line in the brief's decision log: who made it, and when (ms). */
export type Decision = {
  readonly text: string;
  readonly by: "person" | "agent";
  readonly at: number;
};

/** What the design is for and what was decided, kept with it (exported later as DESIGN.md). */
export type Brief = {
  readonly goals: readonly string[];
  readonly tone?: string;
  readonly decisions: readonly Decision[];
};

export type DesignFile = {
  readonly format: 2;
  readonly pages: readonly Page[];
  readonly tokens: Tokens;
  readonly links?: readonly Link[];
  readonly start?: Destination;
  readonly assets?: Readonly<Record<string, Asset>>;
  readonly components?: Readonly<Record<string, Component>>;
  readonly motions?: Motions;
  /** Named widths ({ tablet: 768, desk: 1280 }); a layer's `at` changes apply from each one up. */
  readonly breakpoints?: Readonly<Record<string, number>>;
  /** Recorded paths through the design, replayed as tests. */
  readonly journeys?: readonly Journey[];
  readonly brief?: Brief;
  /** Sample data sets by name, each with named samples of rows. */
  readonly data?: Readonly<Record<string, DataSet>>;
  /** What the person says the design promises. */
  readonly checks?: readonly Check[];
  /** Linked libraries by kit ID (`matter`): their components draw as `matter.button`. */
  readonly libraries?: Readonly<Record<string, LinkedLibrary>>;
};

export const limits = {
  pages: 50,
  screens: 400,
  states: 64,
  layers: 2000,
  depth: 40,
  links: 4000,
  tokens: 2000,
  modes: 8,
  text: 4000,
  id: 64,
  name: 120,
  device: 4000,
  screenHeight: 10_000,
  position: 200_000,
  goals: 12,
  decisions: 60,
  /** One goal, the tone or one decision line. */
  line: 200,
  /** Named options in one agent's proposal set. */
  options: 3,
  optionName: 40,
  /** Layers, screens or tokens an option promises to leave as they are. */
  boundary: 40,
  dataSets: 32,
  samples: 12,
  rows: 200,
  rowFields: 32,
  /** Rows across every data set in the file. */
  allRows: 4000,
  checks: 200,
  says: 200,
  journeys: 100,
  journeySteps: 200,
  /** Styled stretches in one text layer. */
  runs: 200,
  /** Libraries one file links. */
  libraries: 16,
  /** Live WebGL2 / Canvas motion modules per file. */
  motions: 64,
  /** Maximum UTF-8 byte length of a single motion module's source code. */
  motionCodeBytes: 65_536,
} as const;
