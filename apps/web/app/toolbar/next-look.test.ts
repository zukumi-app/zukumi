import { inkColors, paperColors, toFreeColor, type FreeColor } from '@zukumi/model';
import { expect, it } from 'vitest';
import { nextLook, nextWords } from './next-look';

const note = { color: 'mint', format: 'wide' } as const;
const text = { color: 'brick' } as const;
const shape = { variant: 'ellipse', fill: 'sky', stroke: 'blue' } as const;

it('ZFL-10 AK6: with other colours used last should show them on the tools', () => {
  const look = nextLook({ note, text, shape }, 'dark');

  expect(look).toEqual({
    note: { backgroundColor: 'var(--zk-color-note-mint)' },
    text: { stroke: 'var(--zk-color-line-brick)' },
    shape: { fill: 'var(--zk-color-note-sky)', stroke: 'var(--zk-color-line-blue)' },
  });
});

it('ZFL-10 AK6: with a shape without a line should show its fill only', () => {
  const look = nextLook({ note, text, shape: { ...shape, stroke: 'none' } }, 'dark');

  expect(look.shape).toEqual({ fill: 'var(--zk-color-note-sky)', stroke: 'none' });
});

it('with a shape without fill and line should still show its form', () => {
  const look = nextLook({ note, text, shape: { ...shape, fill: 'none', stroke: 'none' } }, 'light');

  expect(look.shape).toEqual({ fill: 'none', stroke: 'currentcolor' });
});

function free(digits: string): FreeColor {
  const color = toFreeColor(digits);
  if (color === null) throw new Error(`${digits} is no colour`);
  return color;
}

const contour: unknown = expect.stringContaining('currentcolor');
const pale = { light: free('ffffff'), dark: free('000000') } as const;

it.each(['light', 'dark'] as const)(
  'ZFL-10 AK6: with a colour like the %s toolbar should draw a contour around it',
  (scheme) => {
    const color = pale[scheme];

    const look = nextLook(
      {
        note: { ...note, color },
        text: { color },
        shape: { ...shape, fill: color, stroke: 'none' },
      },
      scheme,
    );

    expect(look).toEqual({
      note: { backgroundColor: color, outline: contour },
      text: { stroke: color, filter: contour },
      shape: { fill: color, stroke: 'none', filter: contour },
    });
  },
);

it.each([
  ['light', free('000000')],
  ['light', free('7a1f5c')],
  ['dark', free('ffffff')],
  ['dark', free('ffe14d')],
] as const)('ZFL-10 AK6: on the %s toolbar with %s should need no contour', (scheme, color) => {
  const look = nextLook(
    { note: { ...note, color }, text: { color }, shape: { ...shape, fill: color, stroke: 'none' } },
    scheme,
  );

  expect(look).toEqual({
    note: { backgroundColor: color },
    text: { stroke: color },
    shape: { fill: color, stroke: 'none' },
  });
});

it.each(paperColors.filter((color) => color !== 'white'))(
  'ZFL-10 AK6: with %s paper should keep the usual look of the note',
  (color) => {
    const looks = (['light', 'dark'] as const).map((scheme) =>
      nextLook({ note: { ...note, color }, text, shape }, scheme),
    );

    for (const look of looks) expect(look.note).not.toHaveProperty('outline');
  },
);

it('ZFL-10 AK6: with a pale shape should need no contour beside a line that stands out', () => {
  const choices = { note, text, shape: { ...shape, fill: 'white', stroke: 'blue' } } as const;

  expect(nextLook(choices, 'light').shape).not.toHaveProperty('filter');
});

it('ZFL-10 AK6: with a line in a free pale colour and no fill should draw a contour', () => {
  const choices = {
    note,
    text,
    shape: { ...shape, fill: 'none', stroke: free('fff7d6') },
  } as const;

  expect(nextLook(choices, 'light').shape).toEqual({
    fill: 'none',
    stroke: free('fff7d6'),
    filter: contour,
  });
});

it('ZFL-10 AK6: with any colour that has a name should know it in both schemes', () => {
  const schemes = ['light', 'dark'] as const;
  const looks = schemes.flatMap((scheme) => [
    ...paperColors.map((color) => nextLook({ note: { ...note, color }, text, shape }, scheme)),
    ...inkColors.map((color) => nextLook({ note, text: { color }, shape }, scheme)),
  ]);

  expect(looks).toHaveLength(2 * (paperColors.length + inkColors.length));
});

it('ZFL-10 AK6: with other choices used last should name them for screen readers', () => {
  const words = nextWords({ note, text, shape }, (key) => key);

  expect(words).toEqual({
    note: 'color.mint, note.wide',
    text: 'color.brick',
    shape: 'variant.ellipse, color.sky',
  });
});
