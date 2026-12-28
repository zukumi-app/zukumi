import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { useProblemText } from './useProblemText';

const requestId = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';

beforeEach(() => {
  vi.stubGlobal(
    'useText',
    () =>
      (key: string, values: Record<string, string> = {}) =>
        [key, ...Object.values(values)].join(' '),
  );
  return () => {
    vi.unstubAllGlobals();
  };
});

it('with a problem people can do something about should say what', () => {
  const textFor = useProblemText();

  expect(textFor(new ApiError('version_mismatch', requestId))).toBe('problem.version_mismatch');
});

it('with an answer that takes too long should not blame the connection', () => {
  const textFor = useProblemText();

  expect(textFor(new ApiError('timed_out'))).toBe('problem.timed_out');
});

it('ZUG-03 AK2: with somebody else signed in meanwhile should ask to reload', () => {
  const textFor = useProblemText();

  expect(textFor(new ApiError('signed_out', requestId))).toBe('problem.signed_out');
});

it('PER-08 AK2: with any other problem should name the number to report', () => {
  const textFor = useProblemText();

  expect(textFor(new ApiError('unexpected', requestId))).toBe(`problem.other ${requestId}`);
});

it.each([new ApiError('unexpected'), new TypeError('x is not a function')])(
  'with %s should not promise a number that does not exist',
  (error) => {
    const textFor = useProblemText();

    expect(textFor(error)).toBe('problem.otherWithoutId');
  },
);
