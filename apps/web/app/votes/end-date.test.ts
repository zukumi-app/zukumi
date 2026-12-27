import { limits } from '@zukumi/model';
import { expect, it } from 'vitest';
import { endFrom, endRange, endText, usualEnd } from './end-date';

const now = new Date(2026, 11, 24, 9, 41).getTime();
const minute = 60_000;

it('WRK-07 AK10: with nothing chosen should suggest the same hour tomorrow', () => {
  expect(usualEnd(now)).toBe('2026-12-25T09:00');
});

it('WRK-07 AK10: with a time in local hours should send the moment itself', () => {
  expect(endFrom('2026-12-28T17:30', now)).toBe(new Date(2026, 11, 28, 17, 30).toISOString());
});

it('WRK-07 AK10: with the last moment offered should accept it, and nothing after it', () => {
  const { max } = endRange(now);

  expect(max).toBe('2027-01-07T09:41');
  expect(endFrom(max, now)).toBe(new Date(now + limits.longestVoteMs).toISOString());
  expect(endFrom(max, now - minute)).toBeNull();
});

it.each(['', '2026-12-24T09:41', '2026-12-23T12:00'])(
  'WRK-07 AK10: with "%s" should refuse to start',
  (value) => {
    expect(endFrom(value, now)).toBeNull();
  },
);

it.each([
  ['en-GB', 'Monday 28 December at 17:30'],
  ['de-DE', 'Montag, 28. Dezember um 17:30'],
])(
  'WRK-07 AK10, SPR-05 AK1: with the region %s should name the day and the hour as usual there',
  (language, words) => {
    const end = new Date(2026, 11, 28, 17, 30).toISOString();

    expect(endText(end, language)).toBe(words);
  },
);
