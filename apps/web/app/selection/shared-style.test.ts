import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { fillsFor, sharedStyle, strokesFor, styleOperations } from './shared-style';

const shape = boardObject('shape', { fill: 'mint', stroke: 'brick', fontSize: 18 }, { id: 'a' });
const other = boardObject('shape', { fill: 'mint', stroke: 'ink', fontSize: 18 }, { id: 'b' });
const note = boardObject('note', { color: 'mint' }, { id: 'c' });
const connector = boardObject('connector', {}, { id: 'd' });

it('OBJ-03 AK1: with shapes that differ in one part should name the values of the others', () => {
  const style = sharedStyle([shape, other]);

  expect(style).toMatchObject({ fill: 'mint', strokeWidth: 2, fontSize: 18 });
  expect(style).toHaveProperty('stroke', undefined);
});

it('OBJ-14 AK5: with a shape should also offer no fill and no border', () => {
  expect(fillsFor([shape])).toContain('none');
  expect(strokesFor([shape])).toContain('none');
  expect(styleOperations([shape], { stroke: 'none' })).toEqual([
    { op: 'set', object: 'a', props: { stroke: 'none' } },
  ]);
});

it('with several kinds should offer only what all of them have', () => {
  expect(Object.keys(sharedStyle([shape, note]))).toEqual(['fill']);
  expect(sharedStyle([])).toEqual({});
});

it('OBJ-14 AK8: with lines between shapes should still offer everything shapes have', () => {
  const style = sharedStyle([connector, shape]);

  expect(Object.keys(style)).toEqual(Object.keys(sharedStyle([shape])));
  expect(style.fill).toBe('mint');
  expect(style).toHaveProperty('stroke', undefined);
});

it('OBJ-14 AK8: with a fill for shapes and lines should leave the lines alone', () => {
  expect(styleOperations([shape, connector], { fill: 'sky' })).toEqual([
    { op: 'set', object: 'a', props: { fill: 'sky' } },
  ]);
});

it('with a fill for several kinds should change each in its own property', () => {
  expect(styleOperations([shape, note], { fill: 'sky' })).toEqual([
    { op: 'set', object: 'a', props: { fill: 'sky' } },
    { op: 'set', object: 'c', props: { color: 'sky' } },
  ]);
});

it('with objects that already look like this should leave them out', () => {
  expect(styleOperations([shape, other], { stroke: 'ink' })).toEqual([
    { op: 'set', object: 'a', props: { stroke: 'ink' } },
  ]);
});

it('with paper or lines among the objects should not offer to take their colour away', () => {
  expect(fillsFor([shape])).toContain('none');
  expect(fillsFor([shape, note])).not.toContain('none');
  expect(strokesFor([shape, connector])).not.toContain('none');
});

it.each(['card', 'stack', 'pad'] as const)(
  'OBJ-09: with a %s should always offer it a colour',
  (kind) => {
    expect(fillsFor([boardObject(kind)])).not.toContain('none');
  },
);

it.each(['mindmap_node', 'stroke'] as const)(
  'OBJ-11: with a %s should always offer it a line',
  (kind) => {
    expect(strokesFor([boardObject(kind)])).not.toContain('none');
  },
);
