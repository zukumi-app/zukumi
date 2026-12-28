import { phaseOf, restOf, type TimeBox, type WorkshopState } from '@zukumi/model/service';

export type TimedPart = 'round' | 'vote' | 'timer';

/** The time everybody looks at, at one moment. */
export interface CurrentTime {
  readonly of: TimedPart;
  readonly endsAt: string | null;
  /** Milliseconds, `null` without limit. */
  readonly rest: number | null;
  readonly isPaused: boolean;
}

/** In the order in which the server applies changes of the time. A vote can go on for days. */
export function currentTime(
  { round, vote, timer }: WorkshopState,
  now: number,
): CurrentTime | null {
  if (round !== null && phaseOf(round, now) !== 'over') {
    // Before the start its time stands still.
    const time = timeOf('round', round, Math.max(now, Date.parse(round.startsAt)));
    // A round without limit leaves the time to the timer.
    if (time.rest !== null || timer === null) return time;
  }
  if (timer !== null) return timeOf('timer', timer, now);
  return vote?.result === null ? timeOf('vote', vote, now) : null;
}

function timeOf(of: TimedPart, box: TimeBox, now: number): CurrentTime {
  return {
    of,
    endsAt: box.endsAt,
    rest: restOf(box, now),
    isPaused: box.endsAt === null && box.remainingMs !== null,
  };
}

/** How long the shown second lasts. `null` if nothing will change by itself. */
export function untilNextSecond(time: CurrentTime | null): number | null {
  if (time === null || time.isPaused || time.rest === null || time.rest === 0) return null;
  const rest = time.rest % 1000;
  return rest === 0 ? 1000 : rest;
}

export type Moment = 'started' | 'one_minute' | 'over';
const minute = 60_000;

/** Whether the clock has been running down for the same thing before. */
function hadTime(before: CurrentTime | null, { of }: CurrentTime): before is CurrentTime {
  return before?.of === of && before.rest !== null && before.rest > 0;
}

/** What is worth saying between two looks at the time. */
export function momentBetween(
  before: CurrentTime | null,
  after: CurrentTime | null,
): Moment | null {
  if (after === null || after.rest === null) return null;
  if (!hadTime(before, after)) return hasStarted(before, after) ? 'started' : null;
  if (after.rest === 0) return 'over';
  return hasReachedLastMinute(before, after) ? 'one_minute' : null;
}

function hasStarted(before: CurrentTime | null, after: CurrentTime): boolean {
  // The timer has been running since before the round and only comes back into view.
  const isBack = before?.of === 'round' && after.of === 'timer';
  return after.rest !== 0 && !after.isPaused && !isBack;
}

/** A shorter time chosen on the way says nothing about the last minute. */
function hasReachedLastMinute(before: CurrentTime, after: CurrentTime): boolean {
  if (before.endsAt === null || before.endsAt !== after.endsAt) return false;
  return (before.rest ?? 0) > minute && (after.rest ?? 0) <= minute;
}
