import { expect, it } from 'vitest';
import { suggestsLevel } from './level-hint';

function memory(start: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map(Object.entries(start));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
}

it('PER-03 AK5: with the third use of something behind "More" should suggest a higher level', () => {
  const storage = memory();

  const answers = [1, 2, 3].map(() => suggestsLevel(false, storage));

  expect(answers).toEqual([false, false, true]);
});

it('with something else stored under the key should start to count again', () => {
  expect(suggestsLevel(false, memory({ 'zukumi-more-used': 'many' }))).toBe(false);
});

it('PER-03 AK5: with the suggestion shown once should never suggest again, however much is used', () => {
  const storage = memory({ 'zukumi-more-used': '3' });

  const answers = [1, 2, 3, 4].map(() => suggestsLevel(true, storage));

  expect(answers).toEqual([false, false, false, false]);
});
