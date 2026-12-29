import { afterEach, expect, it, vi } from 'vitest';
import { answerRequests } from '../workshop/test-support';
import { loadSharing } from './routes';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['a server that allows a year', { days: 90, longestDays: 365 }, 365],
  ['a server from before', { days: 90 }, 90],
])('ZUG-04: with %s should know its limit', async (_case, days, expected) => {
  answerRequests({ links: [], people: [], limits: { right: 'edit', ...days } });

  const { limits } = await loadSharing('3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11');

  expect(limits).toEqual({ right: 'edit', days: expected });
});
