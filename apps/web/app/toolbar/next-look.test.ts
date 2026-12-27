import { expect, it } from 'vitest';
import { nextLook, nextWords } from './next-look';

const note = { color: 'mint', format: 'wide' } as const;
const text = { color: 'brick' } as const;
const shape = { variant: 'ellipse', fill: 'sky', stroke: 'blue' } as const;

it('ZFL-10 AK6: with other colours used last should show them on the tools', () => {
  const look = nextLook({ note, text, shape });

  expect(look).toEqual({
    note: { backgroundColor: 'var(--sr-color-note-mint)' },
    text: { stroke: 'var(--sr-color-line-brick)' },
    shape: { fill: 'var(--sr-color-note-sky)', stroke: 'var(--sr-color-line-blue)' },
  });
});

it('ZFL-10 AK6: with a shape without a line should show its fill only', () => {
  const look = nextLook({ note, text, shape: { ...shape, stroke: 'none' } });

  expect(look.shape).toEqual({ fill: 'var(--sr-color-note-sky)', stroke: 'none' });
});

it('with a shape without fill and line should still show its form', () => {
  const look = nextLook({ note, text, shape: { ...shape, fill: 'none', stroke: 'none' } });

  expect(look.shape).toEqual({ fill: 'none', stroke: 'currentcolor' });
});

it('ZFL-10 AK6: with other choices used last should name them for screen readers', () => {
  const words = nextWords({ note, text, shape }, (key) => key);

  expect(words).toEqual({
    note: 'color.mint, note.wide',
    text: 'color.brick',
    shape: 'variant.ellipse, color.sky',
  });
});
