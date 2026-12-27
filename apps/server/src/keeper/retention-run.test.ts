import { expect, it } from 'vitest';
import { isRunDue } from './retention-run.ts';

it.each([
  ['no run so far', null, '2026-12-23T12:00:00Z', true],
  ['a run before the last night', '2026-12-22T03:00:00Z', '2026-12-23T03:00:00Z', true],
  ['a run of the last night', '2026-12-23T03:00:00Z', '2026-12-23T23:59:59Z', false],
  ['the night still to come', '2026-12-22T03:00:01Z', '2026-12-23T02:59:59Z', false],
  ['a night missed days ago', '2026-12-18T03:00:00Z', '2026-12-23T01:00:00Z', true],
  ['the turn of the year in between', '2026-12-31T03:00:00Z', '2027-01-01T03:00:00Z', true],
])('VWC-05 AK1: with %s should decide whether a run is due', (_case, last, now, expected) => {
  const isDue = isRunDue(last === null ? null : new Date(last), new Date(now));

  expect(isDue).toBe(expected);
});
