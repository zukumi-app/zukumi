import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError, type FailureCode } from '../api/request';
import { useTemplateProblem } from './use-template-problem';

beforeEach(() => {
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each<[FailureCode, string]>([
  ['round_running', 'templates.paused'],
  ['quota_exceeded', 'templates.full'],
  ['offline', 'the usual words'],
])('BRD-06 AK2: with the answer %s should say what it means for a template: %s', (code, words) => {
  const explain = useTemplateProblem();

  expect(explain(new ApiError(code))).toBe(words);
});
