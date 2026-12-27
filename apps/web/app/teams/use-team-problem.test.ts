import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '~/api/request';
import { useTeamProblem } from './use-team-problem';

beforeEach(() => {
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual text');
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each([
  ['ZUG-07 AK3', 'last_owner'],
  ['ZUG-08 AK6', 'quota_exceeded'],
  ['ZUG-07', 'team_not_empty'],
  ['ZUG-07', 'not_found'],
] as const)('%s: with %s should speak of the team instead of a board', (_id, code) => {
  const textFor = useTeamProblem();

  expect(textFor(new ApiError(code))).toBe(`teams.problem.${code}`);
});

it.each([new ApiError('offline'), new TypeError('x is not a function')])(
  'ZUG-07: with %s should say the same as everywhere',
  (error) => {
    const textFor = useTeamProblem();

    expect(textFor(error)).toBe('the usual text');
  },
);
