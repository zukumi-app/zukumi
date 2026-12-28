import { expect, it } from 'vitest';
import { phaseOf, type TimeBox } from './time-box.ts';
import { changeTime, restOf, type TimeChange } from './time-changes.ts';

const now = Date.parse('2026-12-23T10:00:00.000Z');
const unlimited: TimeBox = { endsAt: null, remainingMs: null };

function at(offsetMs: number): string {
  return new Date(now + offsetMs).toISOString();
}

function running(restMs: number): TimeBox {
  return { endsAt: at(restMs), remainingMs: null };
}

function paused(restMs: number): TimeBox {
  return { endsAt: null, remainingMs: restMs };
}

it.each<[string, TimeBox, number | null]>([
  ['a running time', running(90_000), 90_000],
  ['a time that is over', running(-1), 0],
  ['a paused time', paused(30_000), 30_000],
  ['no limit', unlimited, null],
])('WRK-03 AK2: with %s should tell the rest', (_case, time, rest) => {
  expect(restOf(time, now)).toBe(rest);
});

it.each<[TimeChange, string, TimeBox, TimeBox]>([
  ['pause', 'a running time', running(90_000), paused(90_000)],
  ['pause', 'a paused time', paused(30_000), paused(30_000)],
  ['pause', 'a time that is over', running(-1), running(-1)],
  ['pause', 'no limit', unlimited, unlimited],
  ['resume', 'a paused time', paused(30_000), running(30_000)],
  ['resume', 'a running time', running(90_000), running(90_000)],
  ['add_minute', 'a running time', running(90_000), running(150_000)],
  ['add_minute', 'a paused time', paused(30_000), paused(90_000)],
  ['add_minute', 'a time that is over', running(-5_000), running(60_000)],
  ['add_minute', 'no limit', unlimited, unlimited],
  ['add_five_minutes', 'a running time', running(90_000), running(390_000)],
  ['add_five_minutes', 'a paused time', paused(30_000), paused(330_000)],
  ['add_five_minutes', 'a time that is over', running(-5_000), running(300_000)],
  ['add_five_minutes', 'no limit', unlimited, unlimited],
  ['end', 'a running time', running(90_000), running(0)],
  ['end', 'a paused time', paused(30_000), running(0)],
  ['end', 'no limit', unlimited, running(0)],
  ['end', 'a time that is over', running(-3_000), running(-3_000)],
])('WRK-03 AK1: with "%s" and %s should give the new time', (change, _case, time, expected) => {
  expect(changeTime(time, change, now)).toEqual(expected);
});

const hour = 60 * 60 * 1000;

it.each([
  ['before the start', { startsAt: at(1), endsAt: at(hour), shownAt: null }, 'announced'],
  ['at the start', { startsAt: at(0), endsAt: at(hour), shownAt: null }, 'running'],
  ['just before the end', { startsAt: at(-hour), endsAt: at(1), shownAt: null }, 'running'],
  ['at the end', { startsAt: at(-hour), endsAt: at(0), shownAt: null }, 'countdown'],
  ['just before zero', { startsAt: at(-hour), endsAt: at(-4_999), shownAt: null }, 'countdown'],
  ['at zero', { startsAt: at(-hour), endsAt: at(-5_000), shownAt: null }, 'revealing'],
  [
    'saved, not shown yet',
    { startsAt: at(-hour), endsAt: at(-6_000), shownAt: at(1) },
    'revealing',
  ],
  ['shown', { startsAt: at(-hour), endsAt: at(-7_000), shownAt: at(0) }, 'over'],
  ['no end', { startsAt: at(1 - 24 * hour), endsAt: null, shownAt: null }, 'running'],
  ['no end after a day', { startsAt: at(-24 * hour), endsAt: null, shownAt: null }, 'countdown'],
])('WRK-06 AK2: with a round %s should tell the phase', (_case, round, phase) => {
  expect(phaseOf(round, now)).toBe(phase);
});
