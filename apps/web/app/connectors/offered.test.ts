import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { canReverse } from './offered';
import { offeredForConnectors } from './offered-lines';

const free = { object: null, anchor: null, x: 0, y: 0 };
const fixed = { ...free, object: 'a', anchor: { x: 0, y: 0.5 } };

it('OBJ-04 AK13: with several connectors should offer to turn them, but not to move one end', () => {
  const both = [boardObject('connector'), boardObject('connector'), boardObject('note')];

  expect(offeredForConnectors(both)).toEqual(['reverse']);
});

it('OBJ-04 AK12: with a single connector should offer to move each of its ends', () => {
  const only = boardObject('connector', { start: free, end: free });

  expect(offeredForConnectors([only])).toEqual([
    'reverse',
    'add_caption',
    'choose_start',
    'choose_end',
    'insert_step',
  ]);
});

it('OBJ-04 AK20: with something written on a connector should offer to move it', () => {
  const written = boardObject('connector', {}, { text: 'Yes' });

  expect(offeredForConnectors([written])).toContain('choose_caption');
});

it('OBJ-04 AK16: with a protected connector should not offer to put a step into it', () => {
  const connector = boardObject('connector', { protected: true });

  expect(offeredForConnectors([connector])).not.toContain('insert_step');
});

it('OBJ-04 AK11: with an end at a chosen place should offer to loosen it', () => {
  const connector = boardObject('connector', { start: free, end: fixed });

  expect(offeredForConnectors([connector])).toContain('loosen_ends');
});

it.each([
  ['an arrow at one end', { startTip: 'none', endTip: 'arrow' }, true],
  ['the same tip at both ends', { startTip: 'arrow', endTip: 'arrow' }, false],
  ['no tips', { startTip: 'none', endTip: 'none' }, false],
] as const)('OBJ-04 AK13: with %s should know whether turning it would show', (_, tips, shows) => {
  expect(canReverse([boardObject('note'), boardObject('connector', tips)])).toBe(shows);
});

it('with nothing that is a connector should offer nothing', () => {
  expect(offeredForConnectors([boardObject('note')])).toEqual([]);
});
