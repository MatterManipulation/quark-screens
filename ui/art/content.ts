// How much of a picture is content rather than its background, so the difference share (a
// rank of where to look, never a verdict) reads as a share of what is drawn.

/** The most common colour (sampled, rounded to 16 levels per channel): the background. */
export function background(data: Uint8ClampedArray, width: number, height: number): number[] {
  const counts = new Map<number, number>();
  let best = 0;
  let bestKey = 0;
  for (let y = 0; y < height; y += 3)
    for (let x = 0; x < width; x += 3) {
      const i = (y * width + x) * 4;
      const key =
        ((data[i] ?? 0) >> 4) * 256 + ((data[i + 1] ?? 0) >> 4) * 16 + ((data[i + 2] ?? 0) >> 4);
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      if (n > best) {
        best = n;
        bestKey = key;
      }
    }
  return [(bestKey >> 8) * 16 + 8, ((bestKey >> 4) & 15) * 16 + 8, (bestKey & 15) * 16 + 8];
}

/** Whether pixel i (a byte offset) is content, not the ground: far from the background colour. */
export const off = (data: Uint8ClampedArray, i: number, ground: readonly number[]): boolean =>
  Math.abs((data[i] ?? 0) - (ground[0] ?? 0)) +
    Math.abs((data[i + 1] ?? 0) - (ground[1] ?? 0)) +
    Math.abs((data[i + 2] ?? 0) - (ground[2] ?? 0)) >
  36;

/** Pixels that are content in either picture, each judged against its own background. */
export function contentPixels(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  const groundA = background(a, width, height);
  const groundB = background(b, width, height);
  let count = 0;
  for (let i = 0; i < width * height * 4; i += 4)
    if (off(a, i, groundA) || off(b, i, groundB)) count++;
  return count;
}

/** The share (in %, one decimal) of the content that differs; whole frame when there is none. */
export function contentMismatch(changed: number, content: number, total: number): number {
  return Math.round((changed / Math.max(content, Math.min(total, 1))) * 1000) / 10;
}
