import { z } from 'zod';

export const minuteMs = 60_000;

/** Everybody counts down together before notes appear. */
export const countdownMs = 5_000;

/** A round without an end is over by then, so that nothing stays hidden forever. */
export const longestRoundMs = 24 * 60 * minuteMs;

/** Either running towards a moment, paused with a rest, or without limit (both `null`). */
export const timeBoxSchema = z.object({
  endsAt: z.iso.datetime().nullable(),
  remainingMs: z.int().min(0).nullable(),
});

export type TimeBox = z.infer<typeof timeBoxSchema>;

export interface RoundTimes {
  readonly startsAt: string;
  /** `null` while paused or without limit. */
  readonly endsAt: string | null;
  /** When everybody sees the notes. `null` until the reveal is saved. */
  readonly shownAt: string | null;
}

export type Phase = 'announced' | 'running' | 'countdown' | 'revealing' | 'over';

/** The only place that knows when a round is in which phase. */
export function phaseOf({ startsAt, endsAt, shownAt }: RoundTimes, now: number): Phase {
  if (shownAt !== null) return now < Date.parse(shownAt) ? 'revealing' : 'over';
  const start = Date.parse(startsAt);
  if (now < start) return 'announced';
  const end = endsAt === null ? start + longestRoundMs : Date.parse(endsAt);
  if (now < end) return 'running';
  return now < end + countdownMs ? 'countdown' : 'revealing';
}
