import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { useAdministrationProblem } from './use-administration-problem';

beforeEach(() => {
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each([
  ['the last owner', 'last_owner', 'administration.problem.last_owner'],
  ['an account that is gone', 'not_found', 'administration.problem.not_found'],
  ['no connection', 'offline', 'the usual words'],
] as const)('VWC-03 AK3, VWC-04: with %s should not speak of boards', (_case, code, expected) => {
  expect(useAdministrationProblem()(new ApiError(code))).toBe(expected);
});
