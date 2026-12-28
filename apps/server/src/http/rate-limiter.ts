import type { Clock } from '../clock.ts';

interface Window {
  readonly endsAt: number;
  count: number;
}

/** After this time a key may start again. */
export const windowSeconds = 60;

/** Counts per key in memory, by the minute unless told otherwise. */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();

  private readonly limit: number;
  private readonly clock: Clock;
  private readonly seconds: number;

  constructor(limit: number, clock: Clock, seconds = windowSeconds) {
    this.limit = limit;
    this.clock = clock;
    this.seconds = seconds;
  }

  /** Number of keys in memory. */
  get size(): number {
    return this.windows.size;
  }

  /** `false` if the key has used up its limit. */
  take(key: string): boolean {
    const window = this.windowOf(key);
    window.count += 1;
    return window.count <= this.limit;
  }

  isExhausted(key: string): boolean {
    return this.windowOf(key).count >= this.limit;
  }

  /** Has to be called regularly, because keys can be addresses that must not stay. */
  forgetEnded(): void {
    const now = this.clock.now().getTime();
    for (const [key, { endsAt }] of this.windows) {
      if (endsAt <= now) this.windows.delete(key);
    }
  }

  private windowOf(key: string): Window {
    const now = this.clock.now().getTime();
    const known = this.windows.get(key);
    if (known !== undefined && known.endsAt > now) return known;
    const started = { endsAt: now + this.seconds * 1000, count: 0 };
    this.windows.set(key, started);
    return started;
  }
}
