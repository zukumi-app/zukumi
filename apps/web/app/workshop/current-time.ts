import { phaseOf, restOf, type TimeBox, type WorkshopState } from '@zukumi/model';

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
  return time.rest % 1000 || 1000;
}

export type Moment = 'started' | 'one_minute' | 'over';
const minute = 60_000;

/** What is worth saying between two looks at the time. */
export function momentBetween(
  before: CurrentTime | null,
  after: CurrentTime | null,
): Moment | null {
  if (after === null || after.rest === null) return null;
  const hadTime = before?.of === after.of && before.rest !== null && before.rest > 0;
  if (after.rest === 0) return hadTime ? 'over' : null;
  if (!hadTime) {
    // The timer has been running since before the round and only comes back into view.
    const isBack = before?.of === 'round' && after.of === 'timer';
    return after.isPaused || isBack ? null : 'started';
  }
  // A shorter time chosen on the way says nothing about the last minute.
  const goesOn = before.endsAt !== null && before.endsAt === after.endsAt;
  return goesOn && before.rest > minute && after.rest <= minute ? 'one_minute' : null;
}
