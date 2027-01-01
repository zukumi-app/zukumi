import { expect, it } from 'vitest';
import { dueChoices, dueRange } from './due-dates';

it.each([
  ['a Wednesday', new Date(2026, 11, 30, 23, 59), ['2026-12-30', '2026-12-31', '2027-01-04']],
  ['a Monday', new Date(2027, 0, 4), ['2027-01-04', '2027-01-05', '2027-01-11']],
  ['a Sunday', new Date(2027, 0, 3), ['2027-01-03', '2027-01-04', '2027-01-04']],
])('OBJ-09: with %s should count in days of the person', (_day, now, expected) => {
  const { today, tomorrow, nextWeek } = dueChoices(now);

  expect([today, tomorrow, nextWeek]).toEqual(expected);
});

it.each([
  [null, '2021-01-01', '2036-12-31'],
  ['2026-05-01', '2021-01-01', '2036-12-31'],
  ['1999-05-01', '1999-05-01', '2036-12-31'],
  ['2050-05-01', '2021-01-01', '2050-05-01'],
])('OBJ-09: with the date %s should offer from %s to %s', (due, min, max) => {
  expect(dueRange(new Date(2026, 11, 30), due)).toEqual({ min, max });
});
