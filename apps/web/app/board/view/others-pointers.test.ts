import { expect, it } from 'vitest';
import { othersPointers } from './others-pointers';

const center = { x: 10, y: 20 };

it.each([
  ['shown', { areShown: true, incognito: null, isPresenting: false }, 'moving'],
  [
    'shown during Incognito',
    { areShown: true, incognito: { center }, isPresenting: false },
    center,
  ],
  ['hidden', { areShown: false, incognito: null, isPresenting: false }, 'laser'],
  ['hidden while presenting', { areShown: false, incognito: null, isPresenting: true }, 'hidden'],
  [
    'hidden during Incognito',
    { areShown: false, incognito: { center }, isPresenting: false },
    'hidden',
  ],
] as const)(
  'ZUS-02 AK3, ZUS-12 AK3, AK4: with the pointers of others %s should ask for %s',
  (_case, situation, expected) => {
    expect(othersPointers(situation)).toEqual(expected);
  },
);
