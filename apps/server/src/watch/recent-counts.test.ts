import { expect, it } from 'vitest';
import { RecentCounts } from './recent-counts.ts';

const later = (minutes: number) => new Date(Date.parse('2027-01-31T12:00:00Z') + minutes * 60_000);
const one = (answered: number, failed: number) => new Map([['first', { answered, failed }]]);

it('with several looks should count what has happened until the time is over', () => {
  const recent = new RecentCounts();

  const sums = [
    recent.look(one(1000, 50), later(0)),
    recent.look(one(1100, 60), later(1)),
    recent.look(one(1200, 60), later(10)),
    recent.look(one(1300, 60), later(17)),
  ];

  expect(sums).toEqual([
    { answered: 0, failed: 0 },
    { answered: 100, failed: 10 },
    { answered: 200, failed: 10 },
    { answered: 200, failed: 0 },
  ]);
});

it('with a server started anew should count from zero', () => {
  const recent = new RecentCounts();
  recent.look(one(1000, 0), later(0));

  expect(recent.look(one(20, 5), later(1))).toEqual({ answered: 20, failed: 5 });
});

it('with a server that could not be asked once should not count everything again', () => {
  const recent = new RecentCounts();
  recent.look(one(1000, 50), later(0));
  recent.look(new Map([['first', null]]), later(1));

  expect(recent.look(one(1010, 50), later(2))).toEqual({ answered: 10, failed: 0 });
});
