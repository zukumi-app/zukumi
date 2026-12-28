import type { Asked, Step } from './steps.ts';

export interface TimedStep extends Omit<Step, 'asked'> {
  readonly asked: readonly (Asked & { readonly serverMs: number | null })[];
}

/** People notice everything that takes longer. */
const firstMs = 200;
const beyondServerMs = 300;
const blockMs = 200;
const doneMs = 1_000;

interface Way {
  /** How often in each round. */
  readonly times?: number;
  readonly doneMs?: number;
  readonly blockMs?: number;
  /** Goes on after another way, so nobody has clicked for it. */
  readonly isAftermath?: boolean;
}

const sessionWays: Readonly<Record<string, Way>> = {
  'Sign in': {},
  'Switch the person': {},
  'Sign out': {},
  'Sign out everywhere': {},
  'Join as a guest': {},
  'Leave as a guest': {},
};
const large = { doneMs: 3_000, blockMs: 500 };
const ways: Readonly<Record<string, Way>> = {
  ...sessionWays,
  'Open the search': {},
  'Search all boards': {},
  'Back to the overview': {},
  'Open the notifications': {},
  'Open the settings': {},
  'Open a small board, first time': { doneMs: 1_500 },
  'Open a small board, second time': {},
  'Open a large board, first time': large,
  'Open a large board, second time': large,
  'Open a pictured board, first time': { doneMs: 3_000 },
  'Open a pictured board, second time': { doneMs: 3_000 },
  'Load the pictures of a board': { times: 2, doneMs: 3_000, isAftermath: true },
  'Leave a board': { times: 6 },
  'Create a board': {},
  'Upload a picture': { doneMs: 3_000 },
  'Insert a template': { doneMs: 2_000 },
  'Move everything on a large board': { blockMs: 500 },
  'Undo it on a large board': { blockMs: 500 },
  // How long the server needs is only reported.
  'Save it on a large board': { times: 2, doneMs: Infinity, blockMs: 500, isAftermath: true },
  'Preview of an export, large board': { doneMs: 10_000, blockMs: 500 },
  'Export a large board': { doneMs: 10_000, blockMs: 500 },
  'Copy a large board': large,
  'Delete a board': {},
  'Go on to the next note': {},
  'Select a note right after opening': {},
  'Open the menu of a note': {},
  'Open the workshop menu': {},
  'Connect two shapes': {},
  'Search on a board': {},
  'Open the sharing': {},
  'Copy a link': {},
  'Start a vote': {},
  'Start Incognito': {},
};

/** How often every way has to be measured in a run. */
export function expectedWays(part: string, rounds: number): Readonly<Record<string, number>> {
  const wanted = part === 'session' ? sessionWays : ways;
  return Object.fromEntries(
    Object.entries(wanted).map(([way, { times = 1 }]) => [way, times * rounds]),
  );
}

/** Half of the times are shorter. A way that never ended counts as endless. */
function median(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Infinity;
}

const shown = (milliseconds: number): string =>
  milliseconds === Infinity ? 'never' : String(milliseconds);

/** One line for each way with the usual and the longest time, so that a run can be compared with others. */
export function describeWays(steps: readonly TimedStep[]): string {
  const lines = [...Map.groupBy(steps, ({ way }) => way)].map(([way, rounds]) => {
    const times = (values: readonly number[]): string =>
      `${shown(median(values))} to ${shown(Math.max(...values))}`;
    const first = times(rounds.map(({ firstMs: reactedMs }) => reactedMs ?? Infinity));
    const done = times(rounds.map(({ doneMs: ended }) => ended ?? Infinity));
    const blocked = times(rounds.map(({ blockMs: busy }) => busy));
    return `  ${way}: first reaction ${first}, done ${done}, blocked ${blocked}`;
  });
  return ['Pace in ms, half of the rounds and the longest', ...lines].join('\n');
}

/** Time in the browser that neither the server nor waiting for a free connection explains. */
export function beyondServer({
  browserMs,
  queuedMs,
  serverMs,
}: TimedStep['asked'][number]): number {
  return browserMs - queuedMs - (serverMs ?? 0);
}

/**
 * Names every way that is too slow, with half of its rounds above the limit or one above twice of it,
 * and every way that was measured less often than expected.
 */
export function judge(
  steps: readonly TimedStep[],
  expected: Readonly<Record<string, number>>,
): string[] {
  const measured = Map.groupBy(steps, ({ way }) => way);
  const missing = Object.entries(expected).flatMap(([way, count]) => {
    const found = measured.get(way)?.length ?? 0;
    return found < count ? [`${way}: measured ${String(found)} of ${String(count)} times`] : [];
  });
  const slow = [...measured].flatMap(([way, rounds]) => {
    const limits = ways[way] ?? {};
    const check = (what: string, limit: number, values: readonly number[]): string[] =>
      median(values) > limit || Math.max(...values) > 2 * limit
        ? [`${way}, ${what}: ${values.join(', ')} ms, allowed ${String(limit)}`]
        : [];
    const firsts = rounds.map((step) => step.firstMs ?? Infinity);
    const isStuck = rounds.some((step) => step.doneMs === null);
    return [
      ...(limits.isAftermath === true ? [] : check('first reaction', firstMs, firsts)),
      ...(isStuck
        ? [`${way}: not done in time`]
        : check(
            'done',
            limits.doneMs ?? doneMs,
            rounds.map((step) => step.doneMs ?? Infinity),
          )),
      ...check(
        'blocked',
        limits.blockMs ?? blockMs,
        rounds.map((step) => step.blockMs),
      ),
      ...check(
        'request beyond the server',
        beyondServerMs,
        rounds.map(({ asked }) => Math.max(0, ...asked.map(beyondServer))),
      ),
    ];
  });
  return [...missing, ...slow];
}
