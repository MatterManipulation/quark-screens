// MotionPool: caps concurrent live WebGL2 motion sandboxes at 10 (LRU eviction) so Chromium
// never hits its 16-WebGL-context limit, hands a freed slot back to the most recently evicted
// motion still wanting one, pauses off-screen sandboxes via IntersectionObserver
// at 0% CPU, and holds a bounded in-memory 2× RGBA PNG still cache.
import type { MotionParamValue } from "../../src/model/types.js";

/** Hard ceiling on concurrent live motion iframes (well below Chromium's 16-WebGL-context limit):
 * enough for four motions in both modes side by side. */
export const MAX_LIVE_MOTIONS = 10;
export const DEFAULT_MAX_STILLS = 64;
export const DEFAULT_MAX_STILL_CHARS = 32 * 1024 * 1024;

export type MotionStillKeyParts = {
  readonly codeHash: string;
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
  readonly mode: string;
  readonly light?: boolean;
  readonly tokens: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, MotionParamValue>>;
  readonly stillAt: number;
};

/** Deterministic canonical JSON string for a flat record (keys sorted). */
function canonicalRecordJson(record: Readonly<Record<string, unknown>>): string {
  const keys = Object.keys(record).sort();
  const ordered: Record<string, unknown> = {};
  for (const key of keys) ordered[key] = record[key];
  return JSON.stringify(ordered);
}

/** Deterministic still cache key for a motion frame (includes dpr and light). */
export function motionStillKey(parts: MotionStillKeyParts): string {
  const w = Math.round(parts.width);
  const h = Math.round(parts.height);
  const dpr =
    parts.dpr !== undefined && Number.isFinite(parts.dpr)
      ? Number(Math.max(1, Math.min(4, parts.dpr)).toFixed(2))
      : 2;
  const light = parts.light ?? parts.mode === "light";
  const t = Number.isFinite(parts.stillAt) ? Number(parts.stillAt.toFixed(4)) : 0;
  return JSON.stringify([
    parts.codeHash,
    w,
    h,
    dpr,
    parts.mode,
    light,
    canonicalRecordJson(parts.tokens),
    canonicalRecordJson(parts.params),
    t,
  ]);
}

export type MotionPoolOptions = {
  readonly maxLive?: number;
  readonly maxStills?: number;
  readonly maxStillChars?: number;
};

export class MotionPool {
  readonly maxLive: number;
  readonly maxStills: number;
  readonly maxStillChars: number;

  /** Live slot ID -> eviction callback, maintained in LRU order (oldest first, newest last). */
  private readonly live = new Map<string, () => void>();
  /** Live slot ID -> what to call when a freed slot comes back to it after an eviction. */
  private readonly promotions = new Map<string, (() => void) | undefined>();
  /** Evicted slots still wanting to play, oldest eviction first: a freed slot goes to the newest. */
  private readonly waiting = new Map<
    string,
    { readonly onEvict: () => void; readonly onPromote: () => void }
  >();
  /** Bounded in-memory PNG still cache, maintained in LRU order (oldest first, newest last). */
  private readonly stills = new Map<string, string>();
  private stillChars = 0;

  /** Shared IntersectionObserver for pausing off-screen live motions at 0% CPU. */
  private observer: IntersectionObserver | null = null;
  private readonly watched = new Map<Element, (visible: boolean) => void>();

  constructor(options: MotionPoolOptions = {}) {
    this.maxLive = Math.max(1, options.maxLive ?? MAX_LIVE_MOTIONS);
    this.maxStills = Math.max(1, options.maxStills ?? DEFAULT_MAX_STILLS);
    this.maxStillChars = Math.max(1024, options.maxStillChars ?? DEFAULT_MAX_STILL_CHARS);
  }

  /** Number of currently active live sandboxes. */
  get activeCount(): number {
    return this.live.size;
  }

  /** Active slot IDs in LRU order (least-recently-used first). */
  activeIds(): string[] {
    return [...this.live.keys()];
  }

  /** Whether `id` currently holds a live sandbox slot. */
  isActive(id: string): boolean {
    return this.live.has(id);
  }

  /**
   * Acquire a live sandbox slot for `id`. If already active, marks it most-recently-used.
   * If at capacity (`maxLive`), evicts the least-recently-used slot first and invokes its `onEvict`.
   * With `onPromote`, an evicted slot waits and is handed the next slot `release` frees.
   */
  acquire(id: string, onEvict: () => void, onPromote?: () => void): void {
    this.waiting.delete(id);
    if (this.live.has(id)) {
      this.live.delete(id);
      this.live.set(id, onEvict);
      this.promotions.set(id, onPromote);
      return;
    }
    while (this.live.size >= this.maxLive) {
      const oldestKey = this.live.keys().next().value;
      if (oldestKey === undefined) break;
      const evict = this.live.get(oldestKey);
      const promote = this.promotions.get(oldestKey);
      this.live.delete(oldestKey);
      this.promotions.delete(oldestKey);
      if (evict && promote) this.waiting.set(oldestKey, { onEvict: evict, onPromote: promote });
      if (evict) evict();
    }
    this.live.set(id, onEvict);
    this.promotions.set(id, onPromote);
  }

  /** Bump `id` to most-recently-used if it is currently active. */
  touch(id: string): void {
    const evict = this.live.get(id);
    if (!evict) return;
    this.live.delete(id);
    this.live.set(id, evict);
  }

  /** Release a live sandbox slot (e.g. on unmount or deactivation); a freed slot goes to the
   * most recently evicted motion still waiting. */
  release(id: string): void {
    this.waiting.delete(id);
    this.promotions.delete(id);
    if (!this.live.delete(id)) return;
    const newest = [...this.waiting.keys()].pop();
    if (newest === undefined || this.live.size >= this.maxLive) return;
    const slot = this.waiting.get(newest);
    this.waiting.delete(newest);
    if (!slot) return;
    this.live.set(newest, slot.onEvict);
    this.promotions.set(newest, slot.onPromote);
    slot.onPromote();
  }

  /** Observe viewport intersection for `element` so off-screen motions pause at 0% CPU. */
  observe(element: Element, onVisibleChange: (visible: boolean) => void): () => void {
    if (typeof IntersectionObserver === "undefined") {
      onVisibleChange(true);
      return () => {};
    }
    if (!this.observer) {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const cb = this.watched.get(entry.target);
            if (cb) cb(entry.isIntersecting);
          }
        },
        { threshold: 0 },
      );
    }
    this.watched.set(element, onVisibleChange);
    this.observer.observe(element);
    return () => {
      this.watched.delete(element);
      this.observer?.unobserve(element);
      if (this.watched.size === 0 && this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
    };
  }

  /** Number of cached still PNGs. */
  get stillCount(): number {
    return this.stills.size;
  }

  /** Total character length of cached still PNG data URIs. */
  get stillCacheChars(): number {
    return this.stillChars;
  }

  /** Look up a cached 2× PNG still; bumps recency on hit. */
  getStill(key: string): string | undefined {
    const hit = this.stills.get(key);
    if (hit === undefined) return undefined;
    this.stills.delete(key);
    this.stills.set(key, hit);
    return hit;
  }

  /** Store a 2× PNG still in the bounded LRU cache. */
  setStill(key: string, png: string): void {
    const existing = this.stills.get(key);
    if (existing !== undefined) {
      this.stillChars -= existing.length;
      this.stills.delete(key);
    }
    if (png.length > this.maxStillChars) return;
    while (
      this.stills.size > 0 &&
      (this.stills.size >= this.maxStills || this.stillChars + png.length > this.maxStillChars)
    ) {
      const oldestKey = this.stills.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.stills.get(oldestKey);
      this.stills.delete(oldestKey);
      if (oldestVal) this.stillChars -= oldestVal.length;
    }
    this.stills.set(key, png);
    this.stillChars += png.length;
  }

  /** Clear all cached stills. */
  clearStills(): void {
    this.stills.clear();
    this.stillChars = 0;
  }

  /** Tear down observer and clear all tracked state. */
  dispose(): void {
    this.live.clear();
    this.promotions.clear();
    this.waiting.clear();
    this.clearStills();
    this.watched.clear();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }
}

/** Shared default pool used by `MotionCanvas` instances across the window. */
export const motionPool = new MotionPool();
