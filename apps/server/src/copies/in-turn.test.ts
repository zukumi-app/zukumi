import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { InTurn } from './in-turn.ts';

it('B8: with two requests of a person should begin the second after the first', async () => {
  const [turns, person] = [new InTurn(), randomUUID()];
  const first = Promise.withResolvers<string>();
  const begun: string[] = [];
  const one = turns.during(person, () => {
    begun.push('first');
    return first.promise;
  });
  const two = turns.during(person, () => {
    begun.push('second');
    return Promise.resolve('two');
  });

  await turns.during(randomUUID(), () => Promise.resolve(begun.push('somebody else')));

  expect(begun).toEqual(['first', 'somebody else']);
  first.resolve('one');
  expect(await Promise.all([one, two])).toEqual(['one', 'two']);
});

it('with a failed request should tell only whoever asked and go on', async () => {
  const [turns, person] = [new InTurn(), randomUUID()];
  const failed = turns.during(person, () => Promise.reject(new Error('interrupted')));

  const next = turns.during(person, () => Promise.resolve('done'));

  await expect(failed).rejects.toThrow('interrupted');
  await expect(next).resolves.toBe('done');
});
