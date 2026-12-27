import { expect, it } from 'vitest';
import { ServerClock } from './server-clock';

const noon = Date.parse('2026-12-23T12:00:00.000Z');
const serverTime = (milliseconds: number) => new Date(noon + milliseconds).toISOString();

it('WRK-03 AK2: with messages of different speed should trust the fastest one', () => {
  const clock = new ServerClock();
  clock.observe(serverTime(0), noon + 5_400);
  clock.observe(serverTime(1_000), noon + 6_020);

  expect(clock.at(noon + 10_020)).toBe(noon + 5_000);
});

it('with no message yet should answer the time of the device', () => {
  expect(new ServerClock().at(noon)).toBe(noon);
});

it('with a clock set in the meantime should follow the messages after a new connection', () => {
  const clock = new ServerClock();
  clock.observe(serverTime(0), noon);
  clock.reset();
  clock.observe(serverTime(1_000), noon + 61_000);

  expect(clock.at(noon + 62_000)).toBe(noon + 2_000);
});

it('with many messages should forget the oldest distance', () => {
  const clock = new ServerClock();
  clock.observe(serverTime(0), noon);
  for (let index = 0; index < 10; index += 1) clock.observe(serverTime(index), noon + index + 300);

  expect(clock.at(noon + 300)).toBe(noon);
});
