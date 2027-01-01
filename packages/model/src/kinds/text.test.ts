import { expect, it } from 'vitest';
import { turnPoint } from '../geometry/transform.ts';
import { without } from '../typed-object.ts';
import { kinds } from './index.ts';
import { changeReading, textPadding, widthWithLetters, type TextProps } from './text.ts';

const place = { x: 100, y: 200, order: 'V00000' };
const plain: TextProps = { ...kinds.text.defaults(), ...place, width: 500, fontSize: 20 };

/** Where the first letter stands on the board. */
function lettersOf(props: TextProps): { x: number; y: number } {
  const inside = textPadding(props);
  return turnPoint({ x: props.x + inside, y: props.y + inside }, props, props.rotation);
}

it.each([0, 30, 180])(
  'with signs that get a meaning at an angle of %d degrees should leave its letters where they are',
  (rotation) => {
    const before = { ...plain, rotation };

    const after = { ...before, ...changeReading(before, 'markdown', '# Cake') };

    const [from, to] = [lettersOf(before), lettersOf(after)];
    expect([to.x - from.x, to.y - from.y]).toEqual([expect.closeTo(0, 1), expect.closeTo(0, 1)]);
    expect(after.width - 2 * textPadding(after)).toBe(before.width);
  },
);

it('with signs that lose their meaning again should stand as before', () => {
  const read = { ...plain, ...changeReading(plain, 'markdown', '# Cake') };

  const after = { ...read, ...changeReading(read, 'plain', '# Cake') };

  expect(after).toEqual({ ...plain, sizing: 'fixed' });
});

it('with a single word should get a sheet that has room for a heading', () => {
  expect(changeReading({ ...plain, width: 40 }, 'markdown', 'Cake').width).toBe(320);
});

it.each([
  ['a short line', 'let cake;', 320],
  ['a line that is longer than the sheet', `a\n${'x'.repeat(59)}\nb`, 652],
  ['tabs before a line', `\t\t${'x'.repeat(51)}`, 652],
  ['an endless line', 'x'.repeat(5000), 866.2],
])('for a program with %s should get a sheet that is wide enough', (_, written, expected) => {
  const { width } = changeReading({ ...plain, width: 40 }, 'code', written);

  expect(width).toBeCloseTo(expected);
});

it('with other letters on the smallest sheet should keep it the smallest, and any other as it is', () => {
  const read = { ...plain, ...changeReading({ ...plain, width: 40 }, 'markdown', 'Cake') };

  expect(widthWithLetters(read, 26)).toBe(416);
  expect(widthWithLetters({ ...read, width: 500 }, 26)).toBe(500);
});

it('with another form of a document should leave its sheet as it is', () => {
  const read = { ...plain, readAs: 'markdown', sizing: 'fixed', width: 500 } as const;

  const words = { ...read, ...changeReading(read, 'text', '# Cake') };

  expect(words).toEqual({ ...read, readAs: 'text' });
});

it.each(['plain', 'text', 'markdown', 'code'] as const)(
  'with a text that is read as %s already should change nothing',
  (readAs) => {
    expect(changeReading({ ...plain, readAs, width: 40 }, readAs, 'Cake')).toEqual({});
  },
);

it('with a text from before should give its signs no meaning', () => {
  const before = without(without(plain, 'readAs'), 'language');

  expect(kinds.text.storedSchema.parse(before)).toEqual(plain);
});
