import { z } from 'zod';
import { minuteMs, type TimeBox } from './time-box.ts';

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
