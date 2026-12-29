import { expect, it } from 'vitest';
import { ProblemException } from '../http/problem.ts';
import { stateOf } from './link-state.ts';
import { termsFor, unusedUntil, withinLimits, type LinkTerms } from './link-terms.ts';

const now = new Date('2026-12-28T10:00:00.000Z');
const limits = { days: 90 };
const inDays = (days: number): string =>
  new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

it('ZUG-04: with viewing afterwards should lower the right at the end and close the board later', () => {
  const terms = termsFor({ right: 'edit', expiresAt: inDays(12), afterwards: 'view' }, limits, now);

  expect(terms).toEqual({
    right: 'edit',
    expiresAt: new Date(inDays(102)),
    viewOnlyFrom: new Date(inDays(12)),
  });
});

it.each([
  ['no access afterwards', 'edit', 'none'],
  ['a link that only allows viewing anyway', 'view', 'view'],
] as const)('ZUG-04: with %s should end all access at once', (_case, right, afterwards) => {
  const terms = termsFor({ right, expiresAt: inDays(12), afterwards }, limits, now);

  expect(terms).toEqual({ right, expiresAt: new Date(inDays(12)), viewOnlyFrom: null });
});

it.each([
  ['has passed', inDays(-1)],
  ['is now', inDays(0)],
  ['is later than the organization allows', inDays(91)],
])('ZUG-04: with an end that %s should refuse it', (_case, expiresAt) => {
  const ask = () => termsFor({ right: 'edit', expiresAt, afterwards: 'view' }, limits, now);

  expect(ask).toThrow(ProblemException);
});

/** The organization has shortened its limit to a week since the link was made. */
function changeLongerLink(days: number): LinkTerms {
  const before = {
    right: 'edit',
    expiresAt: new Date(inDays(150)),
    viewOnlyFrom: new Date(inDays(60)),
  } as const;
  const wish = { right: 'comment', expiresAt: inDays(days), afterwards: 'none' } as const;
  return termsFor(wish, { days: 7 }, now, before);
}

it('ZUG-04: with a link from before a shorter limit should let it keep its end', () => {
  expect(changeLongerLink(60)).toMatchObject({ right: 'comment', viewOnlyFrom: null });
});

it('ZUG-04: with a link from before a shorter limit should refuse a later end', () => {
  expect(() => changeLongerLink(61)).toThrow(ProblemException);
});

const replaced: [string, [number | null, number], [number | null, number]][] = [
  ['a later end than allowed now', [null, 60], [null, 7]],
  ['an end within the limit', [null, 5], [null, 5]],
  ['viewing afterwards beyond the limit', [60, 150], [7, 14]],
  ['viewing that has begun already', [-20, 70], [-20, 7]],
];

it.each(replaced)(
  'ZUG-04: with %s should replace a link within the present limit',
  (_case, [viewingFrom, end], [expectedViewing, expectedEnd]) => {
    const dateIn = (days: number | null) => (days === null ? null : new Date(inDays(days)));
    const before = {
      right: 'edit',
      expiresAt: new Date(inDays(end)),
      viewOnlyFrom: dateIn(viewingFrom),
    } as const;

    expect(withinLimits(before, { days: 7 }, now)).toEqual({
      right: 'edit',
      expiresAt: new Date(inDays(expectedEnd)),
      viewOnlyFrom: dateIn(expectedViewing),
    });
  },
);

const link = {
  expiresAt: new Date(inDays(90)),
  revokedAt: null,
  replacedAt: null,
  unusedUntil: unusedUntil(72, now),
};

it.each([
  ['before the time is over', link, inDays(2.9), 'active'],
  ['as soon as the time is over', link, inDays(3), 'expired'],
  ['once somebody has used it', { ...link, unusedUntil: null }, inDays(3), 'active'],
])('ZUG-04: with a link %s should be in the right state', (_case, given, at, state) => {
  expect(stateOf(given, new Date(at))).toBe(state);
});
