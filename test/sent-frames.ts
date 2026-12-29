// What a quark under test sends its windows, counted where it leaves the quark: each frame of
// a state crosses to Matter's host as one message of the quark's process.
import { ChildProcess } from "node:child_process";
import { afterEach } from "vitest";

type Frame = { readonly seq: number; readonly value?: unknown; readonly ops?: unknown };
type Event = { readonly type?: string; readonly watch: string; readonly frame: Frame };
type Sent = { readonly state: "file" | "files" | "still" | "other"; readonly frame: Frame };

const heard: Event[] = [];
const emit = ChildProcess.prototype.emit;
ChildProcess.prototype.emit = function (this: ChildProcess, ...args: never[]) {
  const [name, message] = args as unknown as [string, readonly [string, Event] | undefined];
  if (name === "message" && message?.[0] === "e" && message[1]?.type === "frame")
    heard.push(message[1]);
  return Reflect.apply(emit, this, args);
} as typeof emit;
afterEach(() => void heard.splice(0));

const stateOf = (watch: string): Sent["state"] => {
  const first = heard.find((event) => event.watch === watch && event.frame.seq === 0)?.frame.value;
  if (typeof first !== "object" || first === null) return "other";
  if ("drawn" in first) return "still";
  return "proposals" in first ? "file" : "trash" in first ? "files" : "other";
};

/** The frames sent since the count began, after each state's first. */
export function countFrames() {
  const from = heard.length;
  const frames = (): readonly Sent[] =>
    heard
      .slice(from)
      .filter((event) => event.frame.seq > 0)
      .map((event) => ({ state: stateOf(event.watch), frame: event.frame }));
  return {
    of: (state: Sent["state"]) => frames().filter((sent) => sent.state === state),
    bytes: () => frames().reduce((sum, sent) => sum + JSON.stringify(sent.frame).length, 0),
  };
}
