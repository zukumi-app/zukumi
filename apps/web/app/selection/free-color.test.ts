import type { FreeColor } from '@zukumi/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { colorWord } from './color-word';
import { cssColor, forgetColor, ownColors, rememberColor } from './free-color';

const free = (digits: string): FreeColor => `#${digits}`;

it.each([
  ['a named colour', 'line-brick', 'var(--zk-color-line-brick)'],
  ['a free colour', free('3366cc'), free('3366cc')],
  ['a free colour with its use ahead', `note-${free('3366cc')}`, free('3366cc')],
])('with %s should tell the browser how to paint it', (_case, color, expected) => {
  expect(cssColor(color)).toBe(expected);
});

describe('own colours', () => {
  const [first, second, third] = [free('111111'), free('222222'), free('333333')];

  beforeEach(() => {
    for (const color of ownColors.value) forgetColor(color);
  });

  it('with another one should put it first and keep only a few', () => {
    const colors = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) =>
      free(digit.repeat(6)),
    );
    for (const color of colors) rememberColor(color);

    expect(ownColors.value).toEqual(colors.toReversed().slice(0, 8));
  });

  it('with a step on the way to a colour should only keep the last one', () => {
    rememberColor(first);

    expect(rememberColor(second)).toBe(true);
    expect(rememberColor(third, second)).toBe(true);

    expect(ownColors.value).toEqual([third, first]);
  });

  it('with a known one should leave it where it is', () => {
    rememberColor(first);
    rememberColor(second);

    expect(rememberColor(first)).toBe(false);

    expect(ownColors.value).toEqual([second, first]);
  });

  it('with one taken away should keep the others', () => {
    rememberColor(first);
    rememberColor(second);

    forgetColor(second);

    expect(ownColors.value).toEqual([first]);
  });
});

it.each([
  ['a named colour', 'brick', 'color.brick'],
  ['a free colour', free('3366cc'), free('3366cc')],
])('with %s should say how it is called', (_case, color, expected) => {
  expect(colorWord(color, (key) => key)).toBe(expected);
});
