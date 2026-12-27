import type { Measured } from '../record.ts';
import type { Summary } from './acting.ts';

export interface Goal {
  readonly requirement: string;
  /** At most 5 % of the pictures may take longer, in milliseconds. */
  readonly slow: number;
  readonly computing95: number;
  /** Whether the requirement limits computing on its own. If not, no picture comes before it is computed. */
  readonly limitsComputing: boolean;
  readonly intervalMost: number;
}

export const referenceGoal: Goal = {
  requirement: 'Q-01',
  slow: 20,
  computing95: 8,
  limitsComputing: true,
  intervalMost: Infinity,
};
export const largeGoal: Goal = {
  requirement: 'Q-02',
  slow: 35,
  computing95: 35,
  limitsComputing: false,
  intervalMost: 100,
};
const SLOW_SHARE = 0.05;
const SKIPPED_SHARE = 0.05;

/** What of the goal is missed. The time between pictures only counts with a window. */
export function missedBy(result: Summary, goal: Goal, hasWindow: boolean): string[] {
  const { computing95, slowShare, intervalMost, skippedShare } = result;
  return [
    ...(skippedShare > SKIPPED_SHARE ? ['skipped pictures'] : []),
    ...(computing95 > goal.computing95 ? ['computing'] : []),
    ...(hasWindow && slowShare > SLOW_SHARE ? ['slow pictures'] : []),
    ...(hasWindow && intervalMost > goal.intervalMost ? ['longest picture'] : []),
  ];
}

/** Each value of the action that is furthest from the goal. */
export function worstOf(
  results: readonly Summary[],
  goal: Goal,
  subject: string,
  hasWindow: boolean,
): Measured[] {
  const { requirement } = goal;
  const worst = (key: 'computing95' | 'slowShare' | 'intervalMost'): Summary | undefined =>
    results.toSorted((a, b) => b[key] - a[key])[0];
  const computing = worst('computing95');
  const slow = worst('slowShare');
  const longest = worst('intervalMost');
  if (computing === undefined || slow === undefined || longest === undefined) return [];
  return [
    {
      ...{ requirement, subject, key: 'computing', unit: 'ms', action: computing.name },
      ...{ value: computing.computing95, limit: goal.limitsComputing ? goal.computing95 : null },
    },
    {
      ...{ requirement, subject, key: 'slow', unit: '%', action: slow.name },
      ...{ value: hasWindow ? 100 * slow.slowShare : null, limit: 100 * SLOW_SHARE },
    },
    ...(goal.intervalMost === Infinity
      ? []
      : [
          {
            ...({
              requirement,
              subject,
              key: 'longest',
              unit: 'ms',
              action: longest.name,
            } as const),
            ...{ value: hasWindow ? longest.intervalMost : null, limit: goal.intervalMost },
          },
        ]),
  ];
}
