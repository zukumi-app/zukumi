import { expect, it } from 'vitest';
import { scaledPieces } from './scaled-pieces.ts';

const scales = { fontScale: 2, letterScale: 1 };

it('OBJ-01 AK1: with Arabic, Cyrillic and an emoji should give the emoji a scale of its own', () => {
  expect(scaledPieces('شكرا Клей 🎉', 'rtl', scales)).toEqual([
    { text: 'شكرا ', direction: 'rtl', scale: 1 },
    { text: 'Клей', direction: 'ltr', scale: 1 },
    { text: ' ', direction: 'rtl', scale: 1 },
    { text: '🎉', direction: 'rtl', scale: 2 },
  ]);
});

it.each([
  {
    name: 'an emoji between words against the run',
    text: 'مرحبا Клей 🎉 Дом',
    direction: 'rtl',
    order: ['مرحبا ', ' Дом', '🎉', 'Клей '],
  },
  {
    name: 'an emoji between words of both directions',
    text: 'Клей 🎉 مرحبا',
    direction: 'rtl',
    order: ['Клей', ' ', '🎉', ' مرحبا'],
  },
  {
    name: 'Hebrew around an emoji in a run from the left',
    text: 'Клей אב 🎉 גד',
    direction: 'ltr',
    order: ['Клей ', ' גד', '🎉', 'אב '],
  },
  {
    name: 'a flag, which counts as letters',
    text: 'אב 🇩🇪 Дом',
    direction: 'rtl',
    order: ['אב ', ' Дом', '🇩🇪'],
  },
] as const)('with $name should follow the order on the screen', ({ text, direction, order }) => {
  const pieces = scaledPieces(text, direction, scales);

  expect(pieces.map((piece) => piece.text)).toEqual(order);
});

it.each([
  { name: 'digits', text: 'مرحبا Клей 🎉 14:30' },
  { name: 'a sign that sets the direction', text: 'مرحبا \u{2067}Клей\u{2069} 🎉' },
])('with $name should leave the order to the browser', ({ text }) => {
  expect(scaledPieces(text, 'rtl', scales)).toEqual([{ text, direction: 'rtl', scale: 2 }]);
});

it('with one scale for everything should keep the run whole', () => {
  const text = 'שלום Клей 🎉';

  expect(scaledPieces(text, 'rtl', { fontScale: 2, letterScale: 2 })).toEqual([
    { text, direction: 'rtl', scale: 2 },
  ]);
});
