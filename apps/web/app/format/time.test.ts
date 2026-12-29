import { expect, it } from 'vitest';
import { partOfDay, pastTime } from './time';

const now = Date.parse('2026-01-02T12:00:00Z');

it.each([
  ['2026-01-02T11:58:00Z', 'en', '2 minutes ago'],
  ['2026-01-02T09:00:00Z', 'de', 'vor 3 Stunden'],
  ['2026-01-01T11:00:00Z', 'de', 'gestern'],
])('SPR-05 AK1: with %s in %s should say "%s"', (time, language, text) => {
  expect(pastTime(time, now, language)).toEqual({ type: 'relative', text });
});

it('SPR-05 AK1: with two nights in between should not say "yesterday" after 26 hours', () => {
  const [visited, later] = [new Date(2026, 0, 5, 23), new Date(2026, 0, 7, 1)];

  expect(pastTime(visited.toISOString(), later.getTime(), 'en')).toEqual({
    type: 'relative',
    text: '2 days ago',
  });
});

it.each(['2026-01-02T11:59:40Z', '2026-01-02T12:05:00Z'])(
  'with %s, moments ago or ahead of the own clock, should count as now',
  (time) => {
    expect(pastTime(time, now, 'en')).toEqual({ type: 'now' });
  },
);

it.each([
  ['en', '20 December 2025'],
  ['de', '20. Dezember 2025'],
])('SPR-05 AK1: with a date of last year in %s should name the year', (language, text) => {
  const tag = language === 'en' ? 'en-GB' : language;

  expect(pastTime('2025-12-20T12:00:00Z', now, tag)).toEqual({ type: 'date', text });
});

it.each([
  [4, 'night'],
  [5, 'morning'],
  [10, 'morning'],
  [11, 'day'],
  [17, 'day'],
  [18, 'evening'],
  [21, 'evening'],
  [22, 'night'],
])('BRD-10 AK8: with the hour %i should name the %s', (hour, part) => {
  expect(partOfDay(hour)).toBe(part);
});
