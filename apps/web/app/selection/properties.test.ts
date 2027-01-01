import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { ofKind, sharedValue } from './properties';
import {
  changeObjects,
  commonKind,
  noteScaleOf,
  sizeStepOf,
  sizeSteps,
} from './changing-properties';

const straw = boardObject('note', { color: 'straw' }, { id: 'a' });
const mint = boardObject('note', { color: 'mint' }, { id: 'b' });
const shape = boardObject('shape', {}, { id: 'c' });

it('NOT-02 AK1: with another format should keep height and centre', () => {
  const operations = changeObjects([straw], 'note', { format: 'wide' });

  expect(operations).toEqual([{ op: 'set', object: 'a', props: { format: 'wide', x: -70 } }]);
});

it('NOT-02 AK3: with a mixed selection should change only the notes', () => {
  const operations = changeObjects([straw, shape, mint], 'note', { format: 'wide' });

  expect(operations.map(({ object }) => object)).toEqual(['a', 'b']);
});

it('BAR-03 AK1: with a size chosen by click should scale around the centre', () => {
  const operations = changeObjects([straw], 'note', { scale: 0.7 });

  expect(operations).toEqual([{ op: 'set', object: 'a', props: { scale: 0.7, x: 30, y: 30 } }]);
});

it('with a colour one note already has should leave that note out', () => {
  expect(changeObjects([straw, mint], 'note', { color: 'mint' })).toEqual([
    { op: 'set', object: 'a', props: { color: 'mint' } },
  ]);
});

it('OBJ-02: with larger letters chosen should widen a growing text, so that its lines stay', () => {
  const text = boardObject('text', { sizing: 'auto', width: 120, fontSize: 24 }, { id: 't' });

  const operations = changeObjects([text], 'text', { fontSize: 40 });

  expect(operations).toEqual([{ op: 'set', object: 't', props: { fontSize: 40, width: 200 } }]);
});

it('with signs that get a meaning should put a sheet around the letters', () => {
  const text = boardObject('text', { x: 100, y: 50, width: 500, fontSize: 20 }, { id: 't' });

  const operations = changeObjects([text], 'text', { readAs: 'markdown' });

  const props = { readAs: 'markdown', x: 80, y: 30, width: 540, sizing: 'fixed' };
  expect(operations).toEqual([{ op: 'set', object: 't', props }]);
});

it('with documents of both forms should only change those that have another one', () => {
  const sheet = { x: 80, y: 30, width: 540, sizing: 'fixed' } as const;
  const words = boardObject('text', { ...sheet, readAs: 'text' }, { id: 'w' });
  const read = boardObject('text', { ...sheet, readAs: 'markdown' }, { id: 'm' });

  const operations = changeObjects([words, read], 'text', { readAs: 'text' });

  expect(operations).toEqual([{ op: 'set', object: 'm', props: { readAs: 'text' } }]);
});

it('with a text that becomes a program should make room for its longest line', () => {
  const text = 'x'.repeat(59);
  const line = boardObject('text', { width: 40, fontSize: 20 }, { id: 't', text });

  const [operation] = changeObjects([line], 'text', { readAs: 'code' });

  const width: unknown = expect.closeTo(652, 5);
  expect(operation).toMatchObject({ props: { readAs: 'code', width } });
});

it('OBJ-03 AK2: with another variant should keep place, size and text', () => {
  expect(changeObjects([shape], 'shape', { variant: 'diamond' })).toEqual([
    { op: 'set', object: 'c', props: { variant: 'diamond' } },
  ]);
});

it('with different values should name none, with equal ones the value', () => {
  expect(sharedValue(ofKind([straw, mint], 'note'), 'color')).toBeUndefined();
  expect(sharedValue(ofKind([straw, mint], 'note'), 'format')).toBe('normal');
});

it('with a selection should know whether it has one kind', () => {
  expect(commonKind([straw, mint])).toBe('note');
  expect(commonKind([straw, shape])).toBeNull();
  expect(commonKind([])).toBeNull();
});

it('with a scale between the steps should name none', () => {
  expect(sizeStepOf(1)).toBe('M');
  expect(sizeStepOf(1.1)).toBeUndefined();
});

it('NOT-02 AK1: with a size step chosen should name the scale that belongs to it', () => {
  expect(sizeSteps.map((step) => sizeStepOf(noteScaleOf(step)))).toEqual(sizeSteps);
});
