import { expect, it } from 'vitest';
import { clockText, durationFrom, spokenDuration } from './duration';

it.each([
  [0, '0:00'],
  [1, '0:01'],
  [59_001, '1:00'],
  [299_000, '4:59'],
  [3_600_000, '1:00:00'],
  [10_800_000, '3:00:00'],
])('WRK-03 AK2: with %d ms left should show %s', (milliseconds, expected) => {
  expect(clockText(milliseconds)).toBe(expected);
});

it.each([
  ['en-GB', 300_000, '5 minutes'],
  ['en-GB', 150_000, '2 minutes and 30 seconds'],
  ['de-DE', 3_660_000, '1 Stunde und 1 Minute'],
])(
  'BAR-05 AK3, SPR-05 AK1: with %s as language should say %d ms as %s',
  (language, milliseconds, expected) => {
    expect(spokenDuration(milliseconds, language)).toBe(expected);
  },
);

it.each([
  [0, 9, null],
  [0, 10, 10_000],
  [2, 30, 150_000],
  [180, 0, 10_800_000],
  [180, 1, null],
  [-1, 90, null],
  [Number.NaN, 0, null],
])('WRK-03 AK1: with %d minutes and %d seconds should answer %s', (minutes, seconds, expected) => {
  expect(durationFrom(minutes, seconds)).toBe(expected);
});
