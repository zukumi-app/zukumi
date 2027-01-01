import { mostNoteFontSize } from '@zukumi/model';
import { expect, it } from 'vitest';
import { sizeInBar } from './size-in-bar';
import type { ShownFormat } from './writing-contract';

const format = (
  share: number | null | undefined,
  change: Partial<ShownFormat> = {},
): ShownFormat => ({
  look: {
    ...{ switches: [], color: null, share, link: null, list: null },
    ...{ direction: null, asksForDirection: false },
  },
  tools: ['switches', 'size'],
  textSize: 20,
  marked: null,
  size: null,
  ink: null,
  ...change,
});
const marked = { x: 0, y: 0, width: 10, height: 10 };
const cell = { own: 32, table: 18 };

it.each([
  ['a cell', cell, 32, 32],
  ['a cell that follows its table', { own: null, table: 18 }, 18, null],
  ['a text', { whole: 26 }, 26, 26],
  ['a note that fits its words', { limit: null }, 20, null],
  ['a note with less room than its size needs', { limit: 40 }, 20, 20],
])('with nothing marked in %s should show and change all of it', (_case, size, shown, own) => {
  const all = sizeInBar(format(null, { size }));

  expect(all).toMatchObject({ shown, own });
  expect(all?.commandFor(36)).toEqual({ type: 'size', fontSize: 36 });
});

it.each([
  ['several sizes among them', undefined, undefined],
  ['all of them twice as large', 2, 52],
])('with nothing marked and %s should show that', (_case, share, shown) => {
  const all = sizeInBar(format(share, { size: { whole: 26 } }));

  expect(all).toMatchObject({ shown, own: shown });
});

it('with characters marked should change only these, whatever holds the size of the rest', () => {
  for (const size of [cell, { whole: 20 }, { limit: null }, null]) {
    const command = sizeInBar(format(null, { size, marked }))?.commandFor(30);

    expect(command).toEqual({ type: 'share', share: 1.5 });
  }
});

it('with a note should offer nothing larger than it takes', () => {
  expect(sizeInBar(format(null, { size: { limit: null } }))?.most).toBe(mostNoteFontSize);
});

it('with a title should offer no size', () => {
  expect(sizeInBar(format(null, { tools: ['switches', 'color'], marked }))).toBeNull();
});

it.each([
  ['characters without a size of their own', null, 20, null],
  ['larger ones', 1.3, 26, 26],
  ['ones between two numbers', 1.33, 27, 27],
  ['several sizes', undefined, undefined, undefined],
])('with %s should show their size', (_case, share, shown, own) => {
  expect(sizeInBar(format(share, { marked }))).toMatchObject({ shown, own, canFollow: true });
});

it('with a text of a size between two whole ones should show a whole one', () => {
  expect(sizeInBar(format(null, { textSize: 33.43 }))?.shown).toBe(33);
});

it.each([
  ['another size', 30, 1.5],
  ['the size of the text', 20, null],
  ['the wish to follow it', null, null],
])('with %s should give the characters their share', (_case, fontSize, share) => {
  expect(sizeInBar(format(null))?.commandFor(fontSize)).toEqual({ type: 'share', share });
});
