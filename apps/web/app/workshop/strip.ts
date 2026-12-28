import { limits } from '@zukumi/model';
import { phaseOf, type WorkshopState } from '@zukumi/model/service';
import { currentTime, type CurrentTime } from './current-time';

/** Working openly needs no word of its own. */
export type StripActivity = 'open' | 'hidden' | 'vote' | 'show';

/** What everybody reads above the board. */
export interface StripContent {
  readonly activity: StripActivity;
  readonly brief: string | null;
  readonly step: { readonly number: number; readonly count: number } | null;
  readonly time: CurrentTime | null;
}

/** `null` if there is nothing to say. */
export function stripOf(state: WorkshopState, now: number): StripContent | null {
  const running = currentTime(state, now);
  // Nobody counts the seconds of a vote without limit or over days.
  const time = running?.of === 'vote' && untilCountdown(running) !== 0 ? null : running;
  const activity = activityOf(state, now);
  const step = stepOf(state);
  // A vote and a presentation say themselves what they are about.
  const isQuiet = activity !== 'hidden';
  const isEmpty = time === null && isQuiet && step === null && state.brief === null;
  return isEmpty ? null : { activity, brief: state.brief, step, time };
}

/** Milliseconds until the seconds matter, `null` if they never will. */
export function untilCountdown({ rest }: CurrentTime): number | null {
  return rest === null ? null : Math.max(0, rest - limits.longestTimerMs);
}

function activityOf({ round, vote, presentation }: WorkshopState, now: number): StripActivity {
  if (round !== null && phaseOf(round, now) !== 'over') return 'hidden';
  if (vote?.result === null) return 'vote';
  return presentation === null ? 'open' : 'show';
}

function stepOf({ agenda: { current, steps } }: WorkshopState): StripContent['step'] {
  const index = steps.findIndex(({ id }) => id === current);
  return index === -1 ? null : { number: index + 1, count: steps.length };
}
