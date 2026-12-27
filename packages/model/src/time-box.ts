import { z } from 'zod';

const minuteMs = 60_000;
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

export const timeChangeSchema = z.enum([
  'pause',
  'resume',
  'add_minute',
  'add_five_minutes',
  'end',
]);
export type TimeChange = z.infer<typeof timeChangeSchema>;

/** Milliseconds left, `0` when the time is over, `null` without limit. */
export function restOf({ endsAt, remainingMs }: TimeBox, now: number): number | null {
  return endsAt === null ? remainingMs : Math.max(0, Date.parse(endsAt) - now);
}

export function endingIn(milliseconds: number, now: number): TimeBox {
  return { endsAt: new Date(now + milliseconds).toISOString(), remainingMs: null };
}

/** Without limit there is nothing to add to. */
function longerBy<T extends TimeBox>(milliseconds: number, time: T, now: number): T {
  const rest = restOf(time, now);
  if (rest === null) return time;
  return time.endsAt === null
    ? { ...time, remainingMs: rest + milliseconds }
    : { ...time, ...endingIn(rest + milliseconds, now) };
}

/** The same time if there is nothing to change, for example when pausing twice. */
export function changeTime<T extends TimeBox>(time: T, change: TimeChange, now: number): T {
  const rest = restOf(time, now);
  switch (change) {
    case 'pause':
      return rest === null || rest === 0 ? time : { ...time, endsAt: null, remainingMs: rest };
    case 'resume':
      return time.remainingMs === null ? time : { ...time, ...endingIn(time.remainingMs, now) };
    case 'add_minute':
      return longerBy(minuteMs, time, now);
    case 'add_five_minutes':
      return longerBy(5 * minuteMs, time, now);
    case 'end':
      return rest === 0 ? time : { ...time, ...endingIn(0, now) };
  }
}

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
