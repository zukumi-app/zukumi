import { randomUUID } from 'node:crypto';
import { afterEach, expect, inject, it, vi } from 'vitest';
import { Bus } from '../src/bus/bus.ts';
import { RequestLimits } from '../src/http/request-limits.ts';
import { AskingLimit } from '../src/object-info/asking-limit.ts';

const clock = { now: () => new Date('2026-12-01T10:00:30.000Z') };
let buses: Bus[] = [];

afterEach(() => {
  for (const bus of buses) bus.onApplicationShutdown();
  buses = [];
});

/** As one instance of the server has it. */
function limitOn(url: string): AskingLimit {
  const bus = new Bus(url);
  buses.push(bus);
  return new AskingLimit(clock, bus, new RequestLimits(clock, 300));
}

async function answersOf(limit: AskingLimit, person: string, times: number): Promise<boolean[]> {
  const answers: boolean[] = [];
  for (let count = 0; count < times; count += 1) answers.push(await limit.take(person));
  return answers;
}

it('OBJ-15 AK6: with somebody asking two instances should allow twenty in a minute, not twenty each', async () => {
  const [one, two] = [limitOn(inject('busUrl')), limitOn(inject('busUrl'))];
  await vi.waitUntil(() => buses.every(({ isUp }) => isUp), { timeout: 10_000 });
  const person = randomUUID();

  const answers = [...(await answersOf(one, person, 12)), ...(await answersOf(two, person, 12))];

  expect(answers.filter(Boolean)).toHaveLength(20);
  expect(await two.take(randomUUID())).toBe(true);
});

it('OBJ-15 AK6: with the instances not reaching each other should still stop after twenty', async () => {
  // Nothing listens there.
  const limit = limitOn('redis://127.0.0.1:1');

  const answers = await answersOf(limit, randomUUID(), 22);

  expect(answers.filter(Boolean)).toHaveLength(20);
});
