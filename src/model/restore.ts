// The restore op: `{"op":"restore","version":5}` brings a saved Version back as the design a
// batch starts from. It goes first; any later ops change the restored design. The tools read
// the Version from the store, so this only finds and checks the op.

export type RestoreSplit =
  | { readonly kind: "none" }
  | { readonly kind: "restore"; readonly version: number; readonly rest: readonly unknown[] }
  | { readonly kind: "refuse"; readonly step: number; readonly problem: string };

const isRestore = (op: unknown) =>
  typeof op === "object" && op !== null && (op as { op?: unknown }).op === "restore";

/** Whether the batch restores a Version, which one, and the ops that follow it. */
export function splitRestore(ops: readonly unknown[]): RestoreSplit {
  const at = ops.findIndex(isRestore);
  if (at < 0) return { kind: "none" };
  if (at > 0)
    return {
      kind: "refuse",
      step: at + 1,
      problem: "restore: put it first in the batch; later ops change the restored design.",
    };
  const later = ops.findIndex((op, index) => index > 0 && isRestore(op));
  if (later > 0)
    return { kind: "refuse", step: later + 1, problem: "restore: one Version per batch." };
  const { version, ...rest } = ops[0] as { op: string; version?: unknown };
  const extra = Object.keys(rest).filter((key) => key !== "op");
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
    return {
      kind: "refuse",
      step: 1,
      problem:
        'restore: give version, a Version number from outline with versions: true ({"op":"restore","version":5}).',
    };
  if (extra.length)
    return {
      kind: "refuse",
      step: 1,
      problem: `restore: only version is read, not ${extra.join(", ")}.`,
    };
  return { kind: "restore", version, rest: ops.slice(1) };
}
